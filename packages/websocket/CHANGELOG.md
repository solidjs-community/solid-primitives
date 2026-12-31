# @solid-primitives/websocket

## 2.0.2

### Patch Changes

- 54325d7: `makeReconnectingWS` and `createReconnectingWS` now honor `retries: 0` and `delay: 0`. Before, `retries: 0` reconnected without a limit and `delay: 0` waited 3000 ms.

## 2.0.1

### Patch Changes

- 28d2344: `makeReconnectingWS`, `createReconnectingWS` and `makeHeartbeatWS`: closing the web socket or disposing its owner no longer opens a new connection when a reconnect or a heartbeat is pending. `reconnect()` during the wait opens one connection. A replaced web socket that closes late no longer stops the heartbeat of the new one or sets `createWSState` to `3`, and `createWSState` is `3` after `close()` during the wait. A `close` that was saved before `makeHeartbeatWS` stops the heartbeat too.

## 2.0.0

### Major Changes

- e8ef648: Upgrade to Solid.js 2.0 (`^2.0.0-beta.14`) and add async-reactive message primitives.

  **Breaking changes**

  - Peer dependency is now `solid-js@^2.0.0-beta.14`. All `createEffect` examples in docs now use the Solid 2.0 split form: `createEffect(compute, effect)`.

  **New: `createWSMessage<T>`**

  Reactive `Accessor<T | undefined>` for the most recently received WebSocket message. Cleans up its event listener on owner disposal via `onCleanup`.

  ```ts
  const message = createWSMessage<string>(ws);
  return <p>{message()}</p>;
  ```

  > Note: uses a signal internally, so under burst conditions only the final message before a flush is tracked by effects. For every-message processing, use the planned `wsMessageIterable` / `createWSData` primitives.

  **`createWSState` signal fix**

  Internal signal now uses `{ ownedWrite: true }` to suppress the Solid 2.0 dev-mode `SIGNAL_WRITE_IN_OWNED_SCOPE` diagnostic, which would fire if `ws.close()` is called from inside a component body or reactive computation.

  **Planned for next minor: async message primitives**

  The following are designed and documented but not yet implemented, based on Solid 2.0's `createMemo(AsyncIterable)` model:

  - `wsMessageIterable<T>` — buffered `AsyncIterable` that never drops burst messages; works with `makeReconnectingWS`
  - `createWSData<T>` — async memo over `wsMessageIterable`; suspends `<Loading>` until first message; integrates with `isPending` and `latest`
  - `createWSStore<T>` — reactive store driven by WS messages as draft-mutation patches via `createStore(fn, seed)`

### Patch Changes

- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).
- c98cb2d: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.
- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.
- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

## 2.0.0-next.5

### Patch Changes

- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.

## 2.0.0-next.4

### Patch Changes

- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

## 2.0.0-next.3

### Patch Changes

- Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.

## 2.0.0-next.2

### Patch Changes

- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).

## 2.0.0-next.1

### Major Changes

- e8ef648: Upgrade to Solid.js 2.0 (`^2.0.0-beta.14`) and add async-reactive message primitives.

  **Breaking changes**

  - Peer dependency is now `solid-js@^2.0.0-beta.14`. All `createEffect` examples in docs now use the Solid 2.0 split form: `createEffect(compute, effect)`.

  **New: `createWSMessage<T>`**

  Reactive `Accessor<T | undefined>` for the most recently received WebSocket message. Cleans up its event listener on owner disposal via `onCleanup`.

  ```ts
  const message = createWSMessage<string>(ws);
  return <p>{message()}</p>;
  ```

  > Note: uses a signal internally, so under burst conditions only the final message before a flush is tracked by effects. For every-message processing, use the planned `wsMessageIterable` / `createWSData` primitives.

  **`createWSState` signal fix**

  Internal signal now uses `{ ownedWrite: true }` to suppress the Solid 2.0 dev-mode `SIGNAL_WRITE_IN_OWNED_SCOPE` diagnostic, which would fire if `ws.close()` is called from inside a component body or reactive computation.

  **Planned for next minor: async message primitives**

  The following are designed and documented but not yet implemented, based on Solid 2.0's `createMemo(AsyncIterable)` model:

  - `wsMessageIterable<T>` — buffered `AsyncIterable` that never drops burst messages; works with `makeReconnectingWS`
  - `createWSData<T>` — async memo over `wsMessageIterable`; suspends `<Loading>` until first message; integrates with `isPending` and `latest`
  - `createWSStore<T>` — reactive store driven by WS messages as draft-mutation patches via `createStore(fn, seed)`

## 2.0.0-beta.0

### Major Changes

- Upgrade to Solid.js 2.0 (`^2.0.0-beta.7`).
- `createWSState`: signal now uses `ownedWrite: true` to suppress dev-mode warnings when `ws.close()` is called from within a component or effect.
- New primitive `createWSMessage<T>`: reactive signal containing the latest received WebSocket message. Cleans up its event listener automatically on owner disposal.
- Updated all JSDoc examples to use the Solid 2.0 split `createEffect(compute, effect)` form.

## 1.3.2

### Patch Changes

- f32f209: Update author email for David Di Biase.

## 1.3.1

### Patch Changes

- 53f08cc: fix: Move `"@solid-primitives/source"` export condition under import in package.json
  (Fixes #774, Fixes #749)

## 1.3.0

### Minor Changes

- ea09f71: Remove CJS support. The package is ESM only now.

## 1.2.2

### Patch Changes

- 74db287: Correct the "homepage" field in package.json

## 1.2.1

### Patch Changes

- d23dd74: Add type exports for cjs

## 1.2.0

### Minor Changes

- a3fc4297: bugfix: setup heartbeat after reconnect

## 1.1.0

### Minor Changes

- eb3e9a2d: ready state signal for websockets

## 1.0.0

### Major Changes

- 01b581ed: websocket: rewrite

## 0.3.7

### Patch Changes

- 43ac489f: Add `WebsocketState` type

## 0.3.6

### Patch Changes

- 3fad3789: Revert from publishing separate server, development, and production builds that has to rely on export conditions
  to publishing a single build that can be used in any environment.
  Envs will be checked at with `isDev`and `isServer` consts exported by `"solid-js/web"` so it's still tree-shakeable.

## 0.3.5

### Patch Changes

- 865d5ee9: Fix build. (remove keepNames option)

## 0.3.4

### Patch Changes

- dd2d7d1c: Improve export conditions.

## 0.3.3

### Patch Changes

- b662fe9f: Improve package export contidions for SSR (node, workers, deno)

## 0.3.2

### Patch Changes

- 1f266d23: Updated the reconnectLimit to avoid reconnection on calling disconnect function

## 0.3.1

### Patch Changes

- 7ac41ed: Update to solid-js version 1.5

## Changelog up to version 0.3.0

0.0.100

Initial version. Proposed and waiting for feedback.

0.3.0

Fixed package exports.
