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

Pass entries for local state, or a compute function for derived state. The compute receives a **draft**: a mutable copy of the current contents. On the first run, the draft is a copy of `loadingValue` if you pass one, and empty otherwise. This matches Solid stores, where the seed is both the first draft and, with `seedLoadingValue`, the placeholder. Mutate the draft and return nothing, or return a replacement `Map`. Async computes work the same way: resolve to nothing to commit the draft, or to a replacement.

```ts
const byId = createReactiveMap<string, Item>(draft => {
  draft.clear();
  for (const item of items()) draft.set(item.id, item);
});
```

The current collection is never mutated, so a recompute held by a transition stays invisible until it commits.

An async iterable yields the draft (or replacements) for each version. Yielding the same draft again after mutating it counts as a new version:

```ts
const live = createReactiveMap<string, User>(async function* (draft) {
  for await (const user of updates()) yield draft.set(user.id, user);
});
```

Each yield of the draft commits a copy of it, so the draft stays private: changes made after a yield show up at the next yield. Each such yield copies the collection in O(n), so for large streams, yield once per batch rather than once per entry.

```ts
function createReactiveMap<K, V>(
  entries?: Iterable<readonly [K, V]>,
  options?: { name?: string },
): Map<K, V>;
function createReactiveMap<K, V>(
  compute: (
    draft: Map<K, V>,
  ) =>
    | void
    | ReadonlyMap<K, V>
    | PromiseLike<void | ReadonlyMap<K, V>>
    | AsyncIterable<ReadonlyMap<K, V>>,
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
- **Batching.** Writes follow Solid's batching: a read before the next flush returns the previous contents, while each write builds on the pending ones. So `map.set(k, map.get(k) + 1)` three times in one tick stores 1, not 3. Each write copies the collection, so it costs O(n); prefer one replacement from a compute over many individual writes for bulk changes.
- **Iteration.** Iterators are snapshots of the collection at the time they were created, even if a compute later mutates it in place.
- **Writes to computed collections** are part of the current contents, so the next draft starts with them; a compute that clears its draft or returns a replacement discards them. Before the first value has loaded, a write treats the collection as empty.
- **Writes while an async compute is in flight** behave as they do for an async Solid signal: they don't show while the compute runs, and its result replaces them when it settles. Optimistic collections differ; see below.
- **Native internals.** The collection is `instanceof Map` (or `Set`), but its contents are not stored in the native slots. `structuredClone`, `postMessage` and `Map.prototype.get.call(map, k)` see an empty collection, and `new map.constructor()` throws.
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
- Writes outside an action are dropped while the collection is idle, though `delete()` still returns `true` for a key that was present. While a compute is in flight, they show until it settles.
- Concurrent actions that write the same collection are merged and settle together.
- An optimistic collection without a server value is still useful for transient state. For example, the IDs being saved: `createReactiveSet(() => new Set(), { optimistic: true })` empties itself when each action settles.

## SSR and hydration

With `ssrSource: "server"` (the default), the client adopts the serialized result of an async compute. Solid still runs the compute on the client to track synchronous dependencies. With `ssrSource: "client"`, the server renders `loadingValue` and the client computes the result. With `"hybrid"`, the client adopts the server's first value and continues the stream. Synchronous computes rerun on the client.

**Async generators.** When Solid traces a generator during hydration, it requests the first value and discards the result. If the generator awaits a mocked promise before its first `yield`, that promise may never settle. The generator cannot process `return()` while the wait is pending, so its `finally` block may never run. When possible, start timers and subscriptions after the first `yield`.

Keys and values that cross the wire must be serializable by Solid's serializer: strings, numbers (including `NaN` and `-0`), booleans, bigints, `null`, `undefined`, and serializable objects. Symbol keys are not supported across SSR, and object keys keep their identity only within one runtime.
