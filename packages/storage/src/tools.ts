import {
  type SyncStorage,
  type AsyncStorage,
  type AsyncStorageWithOptions,
  type SyncStorageWithOptions,
} from "./index.ts";

/**
 * adds a `.clear` method to a Storage without one only using `.key`/`.removeItem`
 */
export const addClearMethod = <
  S extends SyncStorage | SyncStorageWithOptions<any>,
  R extends S & { clear: () => void },
>(
  storage: Omit<S, "clear"> & { clear?: () => void },
): R => {
  if (typeof storage.clear === "function") {
    return storage as R;
  }
  (storage as R).clear = () => {
    let key;
    while ((key = storage.key!(0))) {
      storage.removeItem!(key);
    }
  };
  return storage as R;
};

const methodKeys = ["clear", "getItem", "getAll", "setItem", "removeItem", "key", "getLength"];

/**
 * adds a `.withOptions` method that wraps the storage to apply options
 */
export const addWithOptionsMethod = <
  O,
  S extends SyncStorageWithOptions<O> | AsyncStorageWithOptions<O>,
  W extends AsyncStorage | SyncStorage = S extends AsyncStorageWithOptions<O>
    ? AsyncStorage
    : SyncStorage,
>(
  storage: S,
): S & { withOptions: (options: O) => W } => {
  storage.withOptions = (options: O): W =>
    methodKeys.reduce(
      (wrapped, key: keyof S) => {
        if (typeof storage[key] === "function") {
          (wrapped as any)[key] = (...args: Parameters<(typeof storage)[typeof key]>) => {
            args[storage[key].length - 1] = options;
            return storage[key](...args);
          };
        }
        return wrapped;
      },
      {
        get length() {
          return storage.length;
        },
        withOptions: (options: O) => storage.withOptions!(options),
      } as unknown as W,
    ) as unknown as W;
  return storage as S & { withOptions: (options: O) => W };
};

/**
 * Resolves the results of multiple storages in storage order and returns the first
 * valid (truthy) value, so the earliest storage with a value is the source of truth
 * regardless of which storage answers first. All storages are queried in parallel;
 * the result is available once every storage before the winning one has settled.
 * A rejecting storage is skipped like one without a value; if no storage provides
 * a value and at least one rejected, the first rejection (in storage order) is rethrown.
 */
const firstValueInOrder = async (results: unknown[]): Promise<any> => {
  // attach handlers eagerly so later rejections are never reported as unhandled
  const settled = results.map(result =>
    Promise.resolve(result).then(
      value => ({ value }),
      (reason: unknown) => ({ reason, rejected: true as const }),
    ),
  );
  let error: { reason: unknown } | undefined;
  for (const pending of settled) {
    const outcome = await pending;
    if ("rejected" in outcome) error ??= outcome;
    else if (outcome.value) return outcome.value;
  }
  if (error) throw error.reason;
  return null;
};

/**
 * Calls `method` on every storage. With `first`, returns the first storage's valid value
 * (see `firstValueInOrder` when any storage is async); otherwise returns all results.
 * Returns a promise if any storage returned one.
 */
const callStorageMethod = (
  storages: (Storage | AsyncStorage)[],
  method: string,
  args: any[] = [],
  first = false,
) => {
  const results = storages.map(storage => storage[method](...args));
  const isAsync = results.some(
    result => typeof result === "object" && typeof result?.then === "function",
  );
  return isAsync
    ? first
      ? firstValueInOrder(results)
      : Promise.all(results)
    : first
      ? results.filter(Boolean)[0]
      : results;
};

const isNumber = (n: any): n is number => typeof n === "number";

export type StorageMultiplexer = <S extends any[]>(
  ...storages: S
) => AsyncStorage extends S[number] ? AsyncStorage : SyncStorage;

/**
 * combines multiple storages to a single storage
 */
export const multiplexStorage: StorageMultiplexer = (...storages) => ({
  clear: () => callStorageMethod(storages, "clear"),
  getItem: (key: string) => callStorageMethod(storages, "getItem", [key], true),
  setItem: (key: string, value: string) => callStorageMethod(storages, "setItem", [key, value]),
  removeItem: (key: string) => callStorageMethod(storages, "removeItem", [key]),
  key: (no: number) => callStorageMethod(storages, "key", [no], true),
  get length() {
    const lengths: (number | Promise<number> | undefined)[] = storages.map(
      storage => storage.length,
    );
    const isAsync = lengths.some(
      len => len && typeof len === "object" && typeof len.then === "function",
    );
    return (isAsync
      ? Promise.all(lengths).then(lens => Math.max(...lens.filter(isNumber)))
      : Math.max(...lengths.filter(isNumber))) as unknown as number;
  },
});

/**
 * Provides a minimal Storage API wrapper for an object
 */
export const makeObjectStorage = (object: { [key: string]: string }): SyncStorage => ({
  getItem: (key: string) => (Object.hasOwn(object, key) ? (object[key] ?? null) : null),
  setItem: (key: string, value: string) => {
    object[key] = value;
  },
  removeItem: (key: string) => {
    delete object[key];
  },
  key: (index: number) => Object.keys(object)[index],
  get length() {
    return Object.keys(object).length;
  },
  clear: () =>
    Object.keys(object).forEach(key => {
      delete object[key];
    }),
});
