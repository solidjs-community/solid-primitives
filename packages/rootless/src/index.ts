import {
  createRoot,
  getOwner,
  isHydrating,
  onCleanup,
  runWithOwner,
  type Owner,
  type Accessor,
  createSignal,
  type Signal,
  type Setter,
} from "solid-js";
import { isServer } from "@solidjs/web";
import {
  type AnyFunction,
  asArray,
  access,
  noop,
  createMicrotask,
  trueFn,
  INTERNAL_OPTIONS,
  tryOnCleanup,
} from "@solid-primitives/utils";

/**
 * Creates a reactive **sub root**, that will be automatically disposed when it's owner does.
 *
 * @param fn a function in which the reactive state is scoped
 * @param owners reactive root dependency list – cleanup of any of them will trigger sub-root disposal. (Defaults to `getOwner()`)
 * @returns return values of {@link fn}
 *
 * @example
 * const owner = getOwner()
 * const [dispose, memo] = createSubRoot(dispose => {
 *    const memo = createMemo(() => {...})
 *    onCleanup(() => {...}) // <- will cleanup when branch/owner disposes
 *    return [dispose, memo]
 * }, owner, owner2);
 */
export function createSubRoot<T>(fn: (dispose: VoidFunction) => T, ...owners: (Owner | null)[]): T {
  if (owners.length === 0) owners = [getOwner()];
  return runWithOwner(owners[0] ?? null, () =>
    createRoot(dispose => {
      asArray(access(owners)).forEach(
        owner => owner && runWithOwner(owner, onCleanup.bind(void 0, dispose)),
      );
      return fn(dispose);
    }),
  );
}

/**
 * Returns the owner to create lazy roots under. Roots created on demand (on first call, possibly
 * from a descendant scope) must not be created directly on the creator's owner: their slot among
 * its children, and so their hydration id, would depend on when they were first called (Solid
 * warns with RUN_WITH_ANCESTOR_OWNER). A dedicated owner created now takes a fixed slot on the
 * server and the client alike, and roots under it are numbered in call order (#1181).
 * Unowned (e.g. module-level) and explicitly passed owners are used as they are.
 */
const createLazyScope = (owner: Owner | null): Owner | null =>
  owner && owner === getOwner() ? createRoot(getOwner) : owner;

/** @deprecated Renamed to `createSubRoot` */
export const createBranch: typeof createSubRoot = createSubRoot;

/**
 * A wrapper for creating callbacks with `runWithOwner`.
 * It gives you the option to use reactive primitives after root setup and outside of effects.
 *
 * @param callback function that will be ran with owner once called
 * @param owner a root that will trigger the cleanup (Defaults to `getOwner()`)
 * @returns the {@link callback} function
 *
 * @example
 * const handleClick = createCallback(() => {
 *    createEffect(
 *      () => count(),
 *      count => console.log(count),
 *    )
 * })
 */
export const createCallback = <T extends AnyFunction>(
  callback: T,
  owner: Owner | null = getOwner(),
): T => (owner ? (((...args) => runWithOwner(owner, () => callback(...args))) as T) : callback);

/**
 * Executes {@link fn} in a {@link createSubRoot} *(auto-disposing root)*, and returns a dispose function, to dispose computations used inside before automatic cleanup.
 *
 * @param fn a function in which the reactive state is scoped
 * @returns root dispose function
 *
 * @example
 * ```ts
 * const dispose = createDisposable(dispose => {
 *    createEffect(
 *      () => count(),
 *      count => {...},
 *    )
 * });
 * // dispose later (if not, will dispose automatically)
 * dispose()
 * ```
 */
export function createDisposable(
  fn: (dispose: VoidFunction) => void,
  ...owners: (Owner | null)[]
): VoidFunction {
  return createSubRoot(
    dispose => {
      fn(dispose);
      return dispose;
    },
    ...owners,
  );
}

/**
 * Creates a reactive root that is shared across every instance it was used in. Singleton root gets created when the returned function gets first called, and disposed when last reactive context listening to it gets disposed. Only to be recreated again when a new listener appears.
 * @param factory function where you initialize your reactive primitives
 * @returns function, registering reactive owner as one of the listeners, returns the value {@link factory} returned.
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/rootless#createSingletonRoot
 * @example
 * const useState = createSingletonRoot(() => {
 *    return createMemo(() => {...})
 * });
 *
 * // later in a component:
 * const state = useState();
 * state()
 *
 * // in another component
 * // previously created primitive would get reused
 * const state = useState();
 * ...
 */
export function createSingletonRoot<T>(
  factory: (dispose: VoidFunction) => T,
  detachedOwner: Owner | null = getOwner(),
): () => T {
  detachedOwner = createLazyScope(detachedOwner);
  let listeners = 0,
    value: T | undefined,
    disposeRoot: VoidFunction | undefined;

  return () => {
    listeners++;
    onCleanup(() => {
      listeners--;
      queueMicrotask(() => {
        if (!listeners && disposeRoot) {
          disposeRoot();
          disposeRoot = value = undefined;
        }
      });
    });

    if (!disposeRoot) {
      runWithOwner(detachedOwner, () =>
        createRoot(dispose => (value = factory((disposeRoot = dispose)))),
      );
    }

    return value!;
  };
}

/** @deprecated Renamed to `createSingletonRoot` */
export const createSharedRoot: typeof createSingletonRoot = createSingletonRoot;

/**
 * @warning Experimental API - there might be a better way so solve singletons with SSR and hydration.
 *
 * A hydratable version of {@link createSingletonRoot}.
 * It will create a singleton root, unless it's running in SSR or during hydration.
 * Then it will deopt to a calling the {@link factory} function with a regular root.
 * @param factory function where you initialize your reactive primitives
 * @returns
 * ```ts
 * // function that returns the value returned by factory
 * () => T
 * ```
 */
export function createHydratableSingletonRoot<T>(factory: (dispose: VoidFunction) => T): () => T {
  const owner = createLazyScope(getOwner());
  const singleton = createSingletonRoot(factory, owner);
  return () => {
    if (!isServer && !isHydrating()) return singleton();
    // Each call gets its own root here, tied to the caller via tryOnCleanup so it doesn't leak.
    // For module-level singletons (`owner === null`), create a transparent root under the caller
    // on both sides instead of detaching under `null`: detaching severs the `_parent` chain to
    // Solid's `_claimOwner`, making `isHydrating()` return `false` inside streamed boundaries.
    let dispose!: VoidFunction;
    const value = owner
      ? runWithOwner(owner, () => createRoot(d => factory((dispose = d))))
      : createRoot(d => factory((dispose = d)), { transparent: true });
    tryOnCleanup(dispose);
    return value;
  };
}

/**
 * Options for {@link createRootPool}.
 */
export type RootPoolOptions = {
  /**
   * Size of the root pool. Defaults to `100`.
   */
  limit?: number;
};

/**
 * Callback function for {@link createRootPool}. Called when a new root is created.
 * @param arg An accessor that returns the argument passed to {@link RootPoolFunction}.
 * @param active An accessor that returns the active state of the root.
 * When `false`, root is not being used and is waiting in the pool to be reused.
 * @param dispose A function that disposes the root and prevents it from being reused.
 * @returns The result of {@link RootPoolFunction}.
 */
export type RootPoolFactory<TArg, TResult> = (
  arg: Accessor<TArg>,
  active: Accessor<boolean>,
  dispose: VoidFunction,
) => TResult;

/**
 * A function returned by {@link createRootPool}.
 * @param arg The argument passed to {@link RootPoolFactory}.
 */
export type RootPoolFunction<TArg, TResult> = (
  ..._: void extends TArg ? [arg?: TArg] : [arg: TArg]
) => TResult;

/**
 * Creates a pool of roots, that can be reused. Useful for creating components that are mounted and unmounted frequently.
 * When the root is created, it will call the {@link factory} function with a {@link RootPoolFactory} callback.
 * Roots are created by calling the returned function, after cleanup they won't be disposed but instead put back into the pool to be reused.
 * Next time the function is called, it will reuse the root from the pool and update it with the new {@link arg}.
 *
 * @param factory A function that will be called when a new root is created. See {@link RootPoolFactory}.
 * @param options Options for the root pool. See {@link RootPoolOptions}.
 * @returns A function that creates and reuses roots. See {@link RootPoolFunction}.
 *
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/rootless#createRootPool
 *
 * @example
 * ```tsx
 * const useCounter = createRootPool((arg, active, dispose) => {
 *   const [count, setCount] = createSignal(arg())
 *
 *   createEffect(
 *     () => (active() ? count() : undefined),
 *     count => {
 *       if (count === undefined) return
 *       // do some side effect
 *       console.log("count", count)
 *     },
 *   )
 *
 *   return <button onClick={() => setCount(count() + 1)}>Count: {count()}</button>
 * })
 *
 * return <Show when={frequentlyChangedCondidion()}>
 *  {useCounter(1)}
 * </Show>
 * ```
 */
export function createRootPool<TArg, TResult>(
  factory: RootPoolFactory<TArg, TResult>,
  options?: RootPoolOptions,
): RootPoolFunction<TArg, TResult>;
export function createRootPool<TArg, TResult>(
  factory: RootPoolFactory<TArg, TResult>,
  options: RootPoolOptions = {},
): (arg: TArg) => TResult {
  // don't cache roots on the server
  if (isServer) {
    const owner = createLazyScope(getOwner());
    return args =>
      runWithOwner(owner, () => createRoot(dispose => factory(() => args, trueFn, dispose)));
  }

  type Root = {
    v: TResult;
    set: Setter<TArg>;
    dispose(): void;
    setA(value: boolean): boolean;
    active: Accessor<boolean>;
  };

  let length = 0;
  const { limit = 100 } = options,
    pool: Root[] = new Array(limit),
    owner = createLazyScope(getOwner()),
    mapRoot: (dispose: VoidFunction, signal: Signal<TArg>) => Root =
      factory.length > 1
        ? (dispose, [args, set]) => {
            const [active, setA] = createSignal(true, INTERNAL_OPTIONS);
            const root: Root = {
              dispose,
              set,
              setA,
              active,
              v: factory(args, active, () => disposeRoot(root)),
            };
            return root;
          }
        : (dispose, [args, set]) => ({
            dispose,
            set,
            setA: trueFn,
            active: trueFn,
            v: factory(args, trueFn, noop),
          }),
    limitPool = createMicrotask(() => {
      if (length > limit) {
        for (let i = limit; i < length; i++) {
          pool[i]!.dispose();
          pool[i] = undefined!;
        }
        length = limit;
      }
    }),
    cleanupRoot = (root: Root) => {
      if (root.dispose !== noop) {
        pool[length++] = root;
        root.setA(false);
        limitPool();
      }
    },
    disposeRoot = (root: Root) => {
      root.dispose();
      root.dispose = noop;
      const idx = pool.indexOf(root);
      if (idx === -1) root.setA(false);
      else {
        pool[idx] = pool[--length]!;
        pool[length] = undefined!;
      }
    };

  onCleanup(() => {
    for (let i = 0; i < length; i++) pool[i]!.dispose();
    length = 0;
  });

  return arg => {
    let root!: Root;

    if (length) {
      root = pool[--length]!;
      pool[length] = undefined!;
      root.set(() => arg);
      root.setA(true);
    } else
      root = runWithOwner(owner, () =>
        createRoot(dispose =>
          mapRoot(dispose, createSignal(arg as Exclude<TArg, Function>, INTERNAL_OPTIONS)),
        ),
      );

    onCleanup(() => cleanupRoot(root));

    return root.v;
  };
}
