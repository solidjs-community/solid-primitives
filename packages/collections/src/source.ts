import {
  createMemo,
  createOptimistic,
  createRoot,
  createSignal,
  getObserver,
  isHydrating,
  runWithOwner,
  type Accessor,
} from "solid-js";
import { isServer } from "@solidjs/web";

export interface ReactiveCollectionOptions {
  /** Debug name passed to Solid. */
  name?: string;
}

export interface ComputedCollectionOptions<C> extends ReactiveCollectionOptions {
  /**
   * Back the collection with `createOptimistic`: writes inside an action are
   * guesses that revert when the action settles, unless the compute (usually
   * after `refresh`) returns them.
   */
  optimistic?: boolean;
  /** Contents to show while the first compute is pending. */
  loadingValue?: C;
  /** Hold the SSR stream until the first value resolves. */
  deferStream?: boolean;
  /** Where the initial value comes from during hydration. Defaults to `"server"`. */
  ssrSource?: "server" | "hybrid" | "client";
}

/**
 * Computes a collection from a draft: a fresh mutable copy of the current
 * contents (on the first run, a copy of `loadingValue`, or empty without one).
 * Mutate the draft and return nothing, or return a replacement. Async computes
 * may resolve to nothing or a replacement; async iterables yield the draft or
 * replacements.
 */
export type CollectionCompute<Draft, Result> = (
  draft: Draft,
) => void | Result | PromiseLike<void | Result> | AsyncIterable<Result>;

/**
 * Adapt a draft compute to Solid's compute contract. The committed collection
 * is never handed out, so mutations stay invisible until the result commits,
 * including while a transition holds the previous value. An async iterable
 * keeps mutating its draft after a yield, so each yield of the draft commits
 * a snapshot instead.
 */
export function withDraft<C, D extends C>(
  compute: CollectionCompute<D, C>,
  copy: (from: C | undefined) => D,
): (prev: C | undefined) => C | PromiseLike<C> | AsyncIterable<C> {
  return prev => {
    const draft = copy(prev);
    const result = compute(draft);
    if (result === undefined) return draft;
    if (typeof (result as PromiseLike<unknown>).then === "function")
      return (result as PromiseLike<void | C>).then(value => (value === undefined ? draft : value));
    if (typeof (result as AsyncIterable<C>)[Symbol.asyncIterator] === "function")
      return snapshotYields(result as AsyncIterable<C>, draft, copy);
    return result as C;
  };
}

/**
 * Replace each yield of `draft` with a copy. Each step forwards to the
 * source iterator synchronously, so Solid still tracks reads inside the
 * generator and can close it through `return()`.
 */
function snapshotYields<C, D extends C>(
  source: AsyncIterable<C>,
  draft: D,
  copy: (from: C | undefined) => D,
): AsyncIterable<C> {
  const open = (tracing = false): AsyncIterableIterator<C> => {
    const iterator = source[Symbol.asyncIterator]();
    const pull = async (): Promise<IteratorResult<C>> => {
      const step = await iterator.next();
      return !step.done && step.value === draft ? { done: false, value: copy(draft) } : step;
    };
    const close = async (value?: unknown): Promise<IteratorResult<C>> =>
      iterator.return?.(value) ?? { done: true, value };
    return {
      [Symbol.asyncIterator]() {
        return this;
      },
      next() {
        const pending = pull();
        if (tracing) {
          // Solid discards this pull. Observe its rejection and close after
          // synchronous reads are tracked and the real Promise is restored.
          void pending.catch(() => {});
          queueMicrotask(() => void close().catch(() => {}));
        }
        return pending;
      },
      return: close,
    };
  };

  // Solid traces native generators by pulling a self-iterator once. Opening
  // an arbitrary iterable here could subscribe to a stream during hydration.
  return Object.prototype.toString.call(source) === "[object AsyncGenerator]"
    ? open(isHydrationTrace())
    : { [Symbol.asyncIterator]: open };
}

function isHydrationTrace(): boolean {
  // Solid's subFetch temporarily replaces Promise with a mock that skips
  // executors. Live client streams can also start while isHydrating() is true.
  if (isServer) return false;
  let tracing = true;
  void new Promise<void>(resolve => {
    tracing = false;
    resolve();
  });
  return tracing;
}

/** The single Solid node that owns a collection's current contents. */
export interface Source<C> {
  read: Accessor<C>;
  /** Apply a copy-on-write change. Return `undefined` for "no change". */
  update(change: (current: C) => C | undefined): void;
}

export function createSource<C>(
  input: C | ((prev: C | undefined) => C | PromiseLike<C> | AsyncIterable<C>),
  options: ComputedCollectionOptions<C> | undefined,
  empty: C,
): Source<C> {
  // Compute results may be one collection re-yielded after mutation, so they
  // always notify. Only this package's own writes, which copy and never
  // mutate, can be no-ops. Solid compares synchronously inside the setter.
  let writing = false;
  const equals = (prev: C, next: C) => writing && prev === next;
  // Spread, not pick: `loadingValue: undefined` is a declaration Solid honors.
  const { optimistic, ...rest } = options ?? {};
  const [read, write] = (optimistic ? createOptimistic : createSignal)(
    input as any,
    {
      ...rest,
      equals,
    } as any,
  ) as [Accessor<C>, (fn: (prev: C | undefined) => C | undefined) => void];
  return {
    read,
    update: change => {
      writing = true;
      try {
        // Before the first value of a computed collection, writes see it as
        // empty, and a no-op write must not store `undefined` as the value.
        write(prev => change(prev ?? empty) ?? prev ?? empty);
      } finally {
        writing = false;
      }
    },
  };
}

/**
 * Forward `refresh(collection)` to the source node. Solid's refresh key is a
 * local `Symbol("refresh")` that `solid-js` does not export, so it is read off
 * the accessor rather than imported from `@solidjs/signals`: an import could
 * resolve to a second copy of that package with a different symbol.
 */
export function forwardRefresh(target: object, source: Source<unknown>): void {
  const key = Object.getOwnPropertySymbols(source.read).find(
    symbol => symbol.description === "refresh",
  );
  if (key) Object.defineProperty(target, key, { get: () => (source.read as any)[key] });
}

/**
 * Lazily created, shared memos keyed by an argument, so a reader of `get(a)`
 * only reruns when the result for `a` changes. Untracked reads, server reads
 * and reads during hydration go straight to the source: no node is created,
 * and hydration sees exactly what the source adopted from the server.
 */
export class Projections<K, R> {
  #memos = new Map<K, Accessor<R>>();

  constructor(
    private readonly select: (key: K) => R,
    private readonly equals?: (prev: R, next: R) => boolean,
  ) {}

  read(key: K): R {
    if (isServer || !getObserver() || isHydrating()) return this.select(key);
    let memo = this.#memos.get(key);
    if (!memo) {
      // Detached from the reader's owner: the memo is shared by every reader
      // of this key, and is disposed when the last one stops observing it.
      memo = runWithOwner(null, () =>
        createRoot(dispose => {
          const node: Accessor<R> = createMemo(() => this.select(key), {
            equals: this.equals,
            transparent: true,
            unobserved: () => {
              if (this.#memos.get(key) === node) this.#memos.delete(key);
              dispose();
            },
          });
          return node;
        }),
      );
      this.#memos.set(key, memo);
    }
    return memo();
  }
}

type Box<T> = { readonly value: T };
const sameBox = (a: Box<unknown>, b: Box<unknown>) => Object.is(a.value, b.value);

/**
 * Projections of arbitrary values. The value is boxed inside the memo: a
 * memo returning a promise or async iterable would treat it as an async source.
 */
export class ValueProjections<K, R> {
  #inner: Projections<K, Box<R>>;
  constructor(select: (key: K) => R) {
    this.#inner = new Projections(key => ({ value: select(key) }), sameBox);
  }
  read(key: K): R {
    return this.#inner.read(key).value;
  }
}

export function sameItems(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((item, index) => Object.is(item, b[index]));
}
