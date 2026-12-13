import type { Refreshable } from "solid-js";
import {
  createSource,
  forwardRefresh,
  Projections,
  withDraft,
  type CollectionCompute,
  type ComputedCollectionOptions,
  type ReactiveCollectionOptions,
  type Source,
} from "./source.ts";

const EMPTY: ReadonlySet<any> = new Set();

/**
 * A `Set` whose contents live in one Solid signal.
 * `has(v)` and `size` only rerun their readers when their own result changes;
 * iteration and the set-algebra methods track the whole set. Iterators are snapshots.
 */
class ReactiveSet<T> extends Set<T> {
  #source: Source<ReadonlySet<T>>;
  #has: Projections<T, boolean>;
  #size: Projections<void, number>;

  constructor(source: Source<ReadonlySet<T>>) {
    super();
    const read = source.read;
    this.#source = source;
    this.#has = new Projections(value => read().has(value));
    this.#size = new Projections(() => read().size);
    forwardRefresh(this, source);
  }

  override get size(): number {
    return this.#size.read();
  }
  override has(value: T): boolean {
    return this.#has.read(value);
  }

  override add(value: T): this {
    this.#source.update(set => (set.has(value) ? undefined : new Set(set).add(value)));
    return this;
  }
  override delete(value: T): boolean {
    let deleted = false;
    this.#source.update(set => {
      if (!set.has(value)) return;
      deleted = true;
      const next = new Set(set);
      next.delete(value);
      return next;
    });
    return deleted;
  }
  override clear(): void {
    this.#source.update(set => (set.size ? new Set() : undefined));
  }

  override values(): SetIterator<T> {
    return Array.from(this.#source.read()).values() as SetIterator<T>;
  }
  override keys(): SetIterator<T> {
    return this.values();
  }
  override entries(): SetIterator<[T, T]> {
    return Array.from(this.#source.read().entries()).values() as SetIterator<[T, T]>;
  }
  override [Symbol.iterator](): SetIterator<T> {
    return this.values();
  }
  override forEach(callback: (value: T, value2: T, set: Set<T>) => void, thisArg?: unknown): void {
    this.#source.read().forEach(value => callback.call(thisArg, value, value, this));
  }

  // Native set algebra reads the receiver's internal slots, which this facade
  // leaves empty, so each method runs on the current snapshot instead.
  override union<U>(other: ReadonlySetLike<U>): Set<T | U> {
    return this.#source.read().union(other);
  }
  override intersection<U>(other: ReadonlySetLike<U>): Set<T & U> {
    return this.#source.read().intersection(other);
  }
  override difference<U>(other: ReadonlySetLike<U>): Set<T> {
    return this.#source.read().difference(other);
  }
  override symmetricDifference<U>(other: ReadonlySetLike<U>): Set<T | U> {
    return this.#source.read().symmetricDifference(other);
  }
  override isSubsetOf(other: ReadonlySetLike<unknown>): boolean {
    return this.#source.read().isSubsetOf(other);
  }
  override isSupersetOf(other: ReadonlySetLike<unknown>): boolean {
    return this.#source.read().isSupersetOf(other);
  }
  override isDisjointFrom(other: ReadonlySetLike<unknown>): boolean {
    return this.#source.read().isDisjointFrom(other);
  }
}

/**
 * Create a reactive `Set`.
 *
 * Pass values for local state, or a compute function for derived state: it
 * may return a `Set`, a promise of one, or an async iterable of successive
 * sets, and it reruns when its dependencies change or on `refresh(set)`.
 * The next draft includes writes made to a computed set, except writes made
 * while an async compute is in flight, which its result replaces.
 */
export function createReactiveSet<T>(
  values?: Iterable<T>,
  options?: ReactiveCollectionOptions,
): Set<T>;
export function createReactiveSet<T>(
  compute: CollectionCompute<Set<T>, ReadonlySet<T>>,
  options?: ComputedCollectionOptions<ReadonlySet<T>>,
): Refreshable<Set<T>>;
export function createReactiveSet<T>(
  input: Iterable<T> | CollectionCompute<Set<T>, ReadonlySet<T>> = [],
  options?: ComputedCollectionOptions<ReadonlySet<T>>,
): Refreshable<Set<T>> {
  const initial =
    typeof input === "function" ? withDraft(input, prev => new Set(prev)) : new Set(input);
  return new ReactiveSet(createSource(initial, options, EMPTY)) as unknown as Refreshable<Set<T>>;
}
