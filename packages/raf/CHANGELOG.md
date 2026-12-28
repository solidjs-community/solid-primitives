# @solid-primitives/raf

## 4.0.2

### Patch Changes

- e810d49: createMs: reset the counter once it passes `limit`. It only reset when a frame landed exactly on the limit, so with browser frame timestamps it usually kept counting.
- Updated dependencies [b0f8e10]
  - @solid-primitives/utils@7.1.2

## 4.0.1

### Patch Changes

- eb70fe9: fix(raf): keep hydration ids and `added()` aligned between server and client (#1181)

  `targetFPS` with an accessor `fps` (and so `createMs` with one) created a memo only on the client, which took a hydration id and broke hydration of every element rendered after it. It now uses a plain getter. `useGlobalRAF`'s server stub now tracks `add`/`remove` for each registration, so `added()` renders the same value on the server as the hydrating client reads after an `add()` during render.

- Updated dependencies [eb70fe9]
- Updated dependencies [576a214]
  - @solid-primitives/rootless@2.0.1
  - @solid-primitives/utils@7.1.1

## 4.0.0

### Major Changes

- ec17f08: Migrate to Solid.js v2.0 (beta.14)

  ## Breaking Changes

  **Peer dependency**: `solid-js@^2.0.0-beta.14` and `@solidjs/web@^2.0.0-beta.14` are now required.

  ### `@solid-primitives/raf`
  - `isServer` now imported from `@solidjs/web` (not `solid-js/web`)
  - `createRAF`: `running` signal created with `{ ownedWrite: true }` to allow `start()`/`stop()` to be called from within reactive scopes
  - Added `test/server.test.ts` verifying SSR no-op behaviour for `createRAF`, `targetFPS`, and `createMs`

### Minor Changes

- a675c46: Add `createCallbacksSet`, `useGlobalRAF` and `createScheduledLoop`, ported to Solid 2.0 from the original work by Roy Eden (@royeden) in #824.

  - `createCallbacksSet` combines several callbacks into one, so they can share a single `createRAF` loop.
  - `useGlobalRAF` runs callbacks on one shared `requestAnimationFrame` loop held in a singleton root.
  - `createScheduledLoop` gives external frameloop schedulers (e.g. motion's `frame`) the `[running, start, stop]` shape of `createRAF`.

  Fixes in `createRAF`: `stop()` no longer calls `cancelAnimationFrame(0)` when no frame was requested, and calling `start()` twice before a flush no longer starts two loops.

### Patch Changes

- 790b4de: Correct the `createScheduledLoop` motion example: `frame.render` returns the scheduled callback, so it can be passed to `cancelFrame` directly.
- 1b703e1: `createRAF`/`createMs` `start()` no longer tracks its own `running` signal, which made a tracking caller (e.g. one created inside a memo) re-run forever.
- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).
- c98cb2d: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.
- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.
- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

- Updated dependencies [89c5324]
- Updated dependencies [5fc4efa]
- Updated dependencies [4a5bf32]
- Updated dependencies [790b4de]
- Updated dependencies [dd165cd]
- Updated dependencies [7ee755d]
- Updated dependencies [a7f09be]
- Updated dependencies [50e36c9]
- Updated dependencies [c98cb2d]
- Updated dependencies [1b703e1]
- Updated dependencies [638c530]
- Updated dependencies [04a170e]
- Updated dependencies [b7ef2f3]
- Updated dependencies [5c23fda]
  - @solid-primitives/utils@7.0.0
  - @solid-primitives/rootless@2.0.0
  - @solid-primitives/set@1.0.0

## 4.0.0-next.6

### Patch Changes

- 790b4de: Correct the `createScheduledLoop` motion example: `frame.render` returns the scheduled callback, so it can be passed to `cancelFrame` directly.
- Updated dependencies [790b4de]
  - @solid-primitives/set@1.0.0-next.5

## 4.0.0-next.5

### Minor Changes

- a675c46: Add `createCallbacksSet`, `useGlobalRAF` and `createScheduledLoop`, ported to Solid 2.0 from the original work by Roy Eden (@royeden) in #824.

  - `createCallbacksSet` combines several callbacks into one, so they can share a single `createRAF` loop.
  - `useGlobalRAF` runs callbacks on one shared `requestAnimationFrame` loop held in a singleton root.
  - `createScheduledLoop` gives external frameloop schedulers (e.g. motion's `frame`) the `[running, start, stop]` shape of `createRAF`.

  Fixes in `createRAF`: `stop()` no longer calls `cancelAnimationFrame(0)` when no frame was requested, and calling `start()` twice before a flush no longer starts two loops.

## 4.0.0-next.4

### Patch Changes

- 1b703e1: `createRAF`/`createMs` `start()` no longer tracks its own `running` signal, which made a tracking caller (e.g. one created inside a memo) re-run forever.
- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.
- Updated dependencies [1b703e1]
  - @solid-primitives/utils@7.0.0-next.6

## 4.0.0-next.3

### Patch Changes

- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

- Updated dependencies [7ee755d]
- Updated dependencies [638c530]
  - @solid-primitives/utils@7.0.0-next.5

## 4.0.0-next.2

### Patch Changes

- Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.
- Updated dependencies
  - @solid-primitives/utils@7.0.0-next.4

## 4.0.0-next.1

### Patch Changes

- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).
- Updated dependencies [50e36c9]
  - @solid-primitives/utils@7.0.0-next.2

## 4.0.0-next.0

### Major Changes

- ec17f08: Migrate to Solid.js v2.0 (beta.14)

  ## Breaking Changes

  **Peer dependency**: `solid-js@^2.0.0-beta.14` and `@solidjs/web@^2.0.0-beta.14` are now required.

  ### `@solid-primitives/raf`
  - `isServer` now imported from `@solidjs/web` (not `solid-js/web`)
  - `createRAF`: `running` signal created with `{ ownedWrite: true }` to allow `start()`/`stop()` to be called from within reactive scopes
  - Added `test/server.test.ts` verifying SSR no-op behaviour for `createRAF`, `targetFPS`, and `createMs`

### Patch Changes

- Updated dependencies [89c5324]
- Updated dependencies [4a5bf32]
  - @solid-primitives/utils@7.0.0-next.0

## 2.3.4

### Patch Changes

- Updated dependencies [6680ab9]
  - @solid-primitives/utils@6.4.0

## 2.3.3

### Patch Changes

- f32f209: Update author email for David Di Biase.

## 2.3.2

### Patch Changes

- 396812d: Enable verbatimModuleSyntax -> add `type` keyword to all type imports.
- Updated dependencies [396812d]
  - @solid-primitives/utils@6.3.2

## 2.3.1

### Patch Changes

- 53f08cc: fix: Move `"@solid-primitives/source"` export condition under import in package.json
  (Fixes #774, Fixes #749)
- Updated dependencies [53f08cc]
  - @solid-primitives/utils@6.3.1

## 2.3.0

### Minor Changes

- ea09f71: Remove CJS support. The package is ESM only now.

### Patch Changes

- Updated dependencies [ea09f71]
  - @solid-primitives/utils@6.3.0

## 2.2.0

### Minor Changes

- b71cf00: add createMs primitive

## 2.1.16

### Patch Changes

- 74db287: Correct the "homepage" field in package.json

## 2.1.15

### Patch Changes

- Updated dependencies [48d44c0]
  - @solid-primitives/utils@6.2.3

## 2.1.14

### Patch Changes

- d23dd74: Add type exports for cjs
- Updated dependencies [d23dd74]
  - @solid-primitives/utils@6.2.2

## 2.1.13

### Patch Changes

- Updated dependencies [92c1e5c4]
  - @solid-primitives/utils@6.2.1

## 2.1.12

### Patch Changes

- Updated dependencies [3c007b92]
  - @solid-primitives/utils@6.2.0

## 2.1.11

### Patch Changes

- Updated dependencies [2e0bcedf]
  - @solid-primitives/utils@6.1.1

## 2.1.10

### Patch Changes

- Updated dependencies [2f6d3732]
  - @solid-primitives/utils@6.0.0

## 2.1.9

### Patch Changes

- 3fad3789: Revert from publishing separate server, development, and production builds that has to rely on export conditions
  to publishing a single build that can be used in any environment.
  Envs will be checked at with `isDev`and `isServer` consts exported by `"solid-js/web"` so it's still tree-shakeable.
- Updated dependencies [3fad3789]
  - @solid-primitives/utils@5.5.1

## 2.1.8

### Patch Changes

- Updated dependencies [d6559a32]
  - @solid-primitives/utils@5.4.0

## 2.1.8-beta.0

### Patch Changes

- Updated dependencies [d6559a32]
  - @solid-primitives/utils@5.4.0-beta.0

## 2.1.7

### Patch Changes

- 865d5ee9: Fix build. (remove keepNames option)
- Updated dependencies [865d5ee9]
  - @solid-primitives/utils@5.2.1

## 2.1.6

### Patch Changes

- Updated dependencies [c2866ea6]
  - @solid-primitives/utils@5.0.0

## 2.1.5

### Patch Changes

- dd2d7d1c: Improve export conditions.
- Updated dependencies [dd2d7d1c]
  - @solid-primitives/utils@4.0.1

## 2.1.4

### Patch Changes

- Updated dependencies [9ed32b38]
  - @solid-primitives/utils@4.0.0

## 2.1.3

### Patch Changes

- b662fe9f: Improve package export contidions for SSR (node, workers, deno)
- Updated dependencies [a372d0e7]
- Updated dependencies [b662fe9f]
- Updated dependencies [abb8063c]
  - @solid-primitives/utils@3.1.0

## 2.1.2

### Patch Changes

- 7ac41ed: Update to solid-js version 1.5
- Updated dependencies [7ac41ed]
  - @solid-primitives/utils@3.0.2

## 2.1.1

### Patch Changes

- e7870cb: Update deps.

## Changelog up to version 2.1.0

0.0.100

Initial release ported from https://github.com/microcipcip/vue-use-kit/blob/master/src/functions/useRafFn/useRafFn.ts.

1.0.6

Released official version with CJS and SSR support.

1.0.7

Updated to Solid 1.3, switched to peerDependencies

1.0.9

Patched double running and added refresh rate warning (patch by [titoBouzout](https://www.github.com/titoBouzout)).

2.0.0

Patch by [titoBouzout](https://www.github.com/titoBouzout):

- allow to limit fps above 60fps
- remove `runImmediately` – animation loop will have to be initialized manually.
- respect `requestAnimationFrame` signature and give `timeStamp` back to the callback instead of a `deltaTime`
- use cancelAnimationFrame instead of !isRunning

Patch by [thetarnav](https://www.github.com/thetarnav):

- Move FPS limiting feature into a separate `targetFPS` primitive
