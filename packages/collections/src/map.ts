import type { Refreshable } from "solid-js";
import {
  createSource,
  forwardRefresh,
  Projections,
  sameItems,
  ValueProjections,
  withDraft,
  type CollectionCompute,
  type ComputedCollectionOptions,
  type ReactiveCollectionOptions,
  type Source,
} from "./source.ts";

const EMPTY: ReadonlyMap<any, any> = new Map();

/**
 * A `Map` whose contents live in one Solid signal.
 * Tracking is fine-grained: `has(k)`, `get(k)`, `size` and `keys()` only
 * rerun their readers when their own result changes. `values()`, `entries()`,
 * `forEach()` and iteration track the whole map. Iterators are snapshots.
 */
class ReactiveMap<K, V> extends Map<K, V> {
  #source: Source<ReadonlyMap<K, V>>;
  #has: Projections<K, boolean>;
  #get: ValueProjections<K, V | undefined>;
  #size: Projections<void, number>;
  #keys: Projections<void, readonly K[]>;

  constructor(source: Source<ReadonlyMap<K, V>>) {
    super();
    const read = source.read;
    this.#source = source;
    this.#has = new Projections(key => read().has(key));
    this.#get = new ValueProjections(key => read().get(key));
    this.#size = new Projections(() => read().size);
    this.#keys = new Projections<void, readonly K[]>(() => [...read().keys()], sameItems);
    forwardRefresh(this, source);
  }

  override get size(): number {
    return this.#size.read();
  }
  override has(key: K): boolean {
    return this.#has.read(key);
  }
  override get(key: K): V | undefined {
    return this.#get.read(key);
  }

  override set(key: K, value: V): this {
    this.#source.update(map =>
      map.has(key) && Object.is(map.get(key), value) ? undefined : new Map(map).set(key, value),
    );
    return this;
  }
  override delete(key: K): boolean {
    let deleted = false;
    this.#source.update(map => {
      if (!map.has(key)) return;
      deleted = true;
      const next = new Map(map);
      next.delete(key);
      return next;
    });
    return deleted;
  }
  override getOrInsert(key: K, value: V): V {
    return this.getOrInsertComputed(key, () => value);
  }
  override getOrInsertComputed(key: K, callback: (key: K) => V): V {
    // A no-op update reads the pending contents, which a tracked read would not.
    let found = false;
    let result!: V;
    this.#source.update(map => {
      if (map.has(key)) {
        found = true;
        result = map.get(key)!;
      }
      return undefined;
    });
    if (found) return result;
    // As natively: the callback sees +0 for -0, runs outside the update so its
    // own writes are kept, and its result is then set over the latest contents.
    if (Object.is(key, -0)) key = 0 as K;
    result = callback(key);
    this.set(key, result);
    return result;
  }
  override clear(): void {
    this.#source.update(map => (map.size ? new Map() : undefined));
  }

  override keys(): MapIterator<K> {
    return this.#keys.read().values() as MapIterator<K>;
  }
  override values(): MapIterator<V> {
    return Array.from(this.#source.read().values()).values() as MapIterator<V>;
  }
  override entries(): MapIterator<[K, V]> {
    return Array.from(this.#source.read().entries()).values() as MapIterator<[K, V]>;
  }
  override [Symbol.iterator](): MapIterator<[K, V]> {
    return this.entries();
  }
  override forEach(callback: (value: V, key: K, map: Map<K, V>) => void, thisArg?: unknown): void {
    this.#source.read().forEach((value, key) => callback.call(thisArg, value, key, this));
  }
}

/**
 * Create a reactive `Map`.
 *
 * Pass entries for local state, or a compute function for derived state: it
 * may return a `Map`, a promise of one, or an async iterable of successive
 * maps, and it reruns when its dependencies change or on `refresh(map)`.
 * The next draft includes writes made to a computed map, except writes made
 * while an async compute is in flight, which its result replaces.
 */
export function createReactiveMap<K, V>(
  entries?: Iterable<readonly [K, V]>,
  options?: ReactiveCollectionOptions,
): Map<K, V>;
export function createReactiveMap<K, V>(
  compute: CollectionCompute<Map<K, V>, ReadonlyMap<K, V>>,
  options?: ComputedCollectionOptions<ReadonlyMap<K, V>>,
): Refreshable<Map<K, V>>;
export function createReactiveMap<K, V>(
  input: Iterable<readonly [K, V]> | CollectionCompute<Map<K, V>, ReadonlyMap<K, V>> = [],
  options?: ComputedCollectionOptions<ReadonlyMap<K, V>>,
): Refreshable<Map<K, V>> {
  const initial =
    typeof input === "function" ? withDraft(input, prev => new Map(prev)) : new Map(input);
  return new ReactiveMap(createSource(initial, options, EMPTY)) as unknown as Refreshable<
    Map<K, V>
  >;
}
