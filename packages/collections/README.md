<p>
  <img width="100%" src="https://assets.solidjs.com/banner?type=Primitives&background=tiles&project=Collections" alt="Solid Primitives Collections">
</p>

# @solid-primitives/collections

Reactive `Map` and `Set` with fine-grained tracking, async and refreshable sources, optimistic updates, and SSR.

Each collection keeps its contents as an immutable native `Map` or `Set` inside a single Solid signal. Async loading, `refresh`, `isPending`, optimistic updates, streaming SSR and hydration are Solid's own behavior for that signal. On top of it, reads are fine-grained: `has(k)`, `get(k)`, `size` and `keys()` only rerun their readers when their own result changes.

- [`createReactiveMap`](#createreactivemap)
- [`createReactiveSet`](#createreactiveset)

> For synchronous mutable classes that don't need an owner, see [`@solid-primitives/map`](../map/README.md) and [`@solid-primitives/set`](../set/README.md).

## Installation

```sh
npm install @solid-primitives/collections
# or
yarn add @solid-primitives/collections
# or
pnpm add @solid-primitives/collections
```

## `createReactiveMap`

```ts
import { createReactiveMap } from "@solid-primitives/collections";

// Local state.
const scores = createReactiveMap<string, number>([["alice", 0]]);
scores.set("alice", 1);

// Derived state: reruns when groupId() changes, or on refresh(users).
const users = createReactiveMap(async () => {
  const list = await fetchUsers(groupId());
  return new Map(list.map(user => [user.id, user]));
});
```

Pass entries for local state, or a compute function for derived state. The compute is handed to Solid unchanged, so it may return a `Map`, a promise of one, or an async iterable of successive maps. It receives the previous map as its argument.

Every returned or yielded collection counts as a new version, even if it is the same instance. A compute can mutate one collection and yield it again, mutate `prev` and return it, or produce new collections:

```ts
const live = createReactiveMap<string, User>(async function* () {
  const users = new Map<string, User>();
  for await (const user of updates()) yield users.set(user.id, user);
});
```

Readers update when the collection is returned or yielded, not when it is mutated: mutate it only inside the compute, right before yielding it.

```ts
function createReactiveMap<K, V>(
  entries?: Iterable<readonly [K, V]>,
  options?: { name?: string },
): Map<K, V>;
function createReactiveMap<K, V>(
  compute: (
    prev: ReadonlyMap<K, V> | undefined,
  ) => ReadonlyMap<K, V> | PromiseLike<ReadonlyMap<K, V>> | AsyncIterable<ReadonlyMap<K, V>>,
  options?: {
    name?: string;
    optimistic?: boolean;
    loadingValue?: ReadonlyMap<K, V>;
    deferStream?: boolean;
    ssrSource?: "server" | "hybrid" | "client";
  },
): Refreshable<Map<K, V>>;
```

## `createReactiveSet`

```ts
import { createReactiveSet } from "@solid-primitives/collections";

const selected = createReactiveSet<string>(["a"]);
selected.add("b");

const permissions = createReactiveSet(async () => new Set(await fetchPermissions(role())));
```

The same rules as `createReactiveMap` apply. `has(v)` and `size` are tracked independently; iteration and the set-algebra methods (`union`, `intersection`, …) track the whole set and return plain `Set`s.

## Behavior

- **Tracking.** `get(k)` and `has(k)` are tracked per key and separately, so a value change doesn't rerun `has` readers, and a key added with `undefined` doesn't rerun `get` readers. `size` and `keys()` don't rerun on value-only changes. `values()`, `entries()`, `forEach()` and iteration track the whole collection.
- **Batching.** Writes follow Solid's batching: a read before the next flush returns the previous contents. Each write copies the collection, so it costs O(n); prefer one replacement from a compute over many individual writes for bulk changes.
- **Iteration.** Iterators are snapshots of the collection at the time they were created, even if a compute later mutates it in place.
- **Writes to computed collections** last until the compute runs again. Before the first value has loaded, a write treats the collection as empty.
- **Async.** Reading a collection whose first value is still loading suspends like any async Solid source: wrap readers in `<Loading>`, or pass `loadingValue`. Use `isPending(() => map.size)` for later reloads and `refresh(map)` to rerun the compute.
- **Values are stored as-is**, including promises: `map.get(k)` returns a stored promise rather than awaiting it.

## Optimistic updates

With `optimistic: true`, a computed collection is backed by Solid's `createOptimistic`. Writes inside an `action` show immediately and revert when the action settles, unless the compute returns them by then — usually after `refresh`:

```ts
const todos = createReactiveMap(async () => toMap(await fetchTodos()), { optimistic: true });

const rename = action(function* (id: string, title: string) {
  todos.set(id, { ...todos.get(id)!, title });
  yield saveTodo(id, title);
  refresh(todos);
});
```

- A rejected action rolls the guess back.
- Writes outside an action are dropped while the collection is idle. While a compute is in flight, they show until it settles.
- Concurrent actions that write the same collection are merged and settle together.
- An optimistic collection without a server value is still useful for transient state. For example, the IDs being saved: `createReactiveSet(() => new Set(), { optimistic: true })` empties itself when each action settles.

## SSR and hydration

Async computes resolve on the server and their result is serialized to the client, which adopts it instead of recomputing (`ssrSource: "server"`, the default). `ssrSource: "client"` renders `loadingValue` on the server and computes on the client; `"hybrid"` adopts the server's first value and continues on the client. Synchronous computes rerun on the client.

Keys and values that cross the wire must be serializable by Solid's serializer: strings, numbers (including `NaN` and `-0`), booleans, bigints, `null`, `undefined`, and serializable objects. Symbol keys are not supported across SSR, and object keys keep their identity only within one runtime.

## Not included

Weak collections (see `ReactiveWeakMap` and `ReactiveWeakSet` in [`@solid-primitives/map`](../map/README.md) and [`@solid-primitives/set`](../set/README.md)), deep reactivity, live iterators, and native intrinsics on the facade (`Map.prototype.get.call(map, k)`, `structuredClone(map)`; copy with `new Map(map)` first).
