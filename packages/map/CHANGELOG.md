# @solid-primitives/map

## 1.0.2

### Patch Changes

- 434cbb4: Bind the methods returned by the deprecated `createMap` proxy to the underlying map, so `get`, `set`, `has`, `delete`, `forEach` and iteration no longer throw on the value it returns.

  The bound function is cached, so `map.get` is the same function object on every read, and a bound method ignores a later `.call`: `map.get.call(other, k)` reads the bound map, not `other`.

- 8058dee: `set` on the value returned by the deprecated `createMap` now returns that callable map, as its type says, instead of the underlying `ReactiveMap`.

## 1.0.1

### Patch Changes

- 3c9f744: Notify `ReactiveMap.values()` subscribers when inserting a new key with value `undefined`.

## 1.0.0

### Major Changes

- 56e6762: Migrate to Solid.js v2.0 (beta.14)

  ## Breaking Changes

  **Peer dependencies**: `solid-js@^2.0.0-beta.14` and `@solidjs/web@^2.0.0-beta.14` are now required.

  - `batch` is no longer used internally — Solid 2.0 auto-batches all writes, so multiple `dirty()` calls within a single `set`, `delete`, or `clear` are naturally coalesced
  - Added `test/server.test.ts` to verify safe SSR behavior

### Patch Changes

- 790b4de: Fix `ReactiveSet` / `ReactiveMap` iteration methods (`keys()`, `values()`, `entries()`, `[Symbol.iterator]()`) only subscribing once the iterator was first advanced (#830).

  They were generator methods, so the `track()` call in their body did not run until the first `next()`. Creating an iterator inside a tracking scope and consuming it later (e.g. in an effect's apply phase or a `setTimeout`) registered no dependency. They are now plain methods that track immediately and return the native `Set`/`Map` iterator.

  **Behavior change:** tracking now happens when the iterator is created, not when it is consumed. Calling `set.values()` inside a tracking scope subscribes to structural changes even if the iterator is never iterated. The returned iterators are now native `SetIterator`/`MapIterator` objects rather than generator objects.

- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).
- c98cb2d: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.
- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.
- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

- Updated dependencies [50e36c9]
- Updated dependencies [c98cb2d]
- Updated dependencies [1b703e1]
- Updated dependencies [638c530]
- Updated dependencies [254a964]
  - @solid-primitives/trigger@3.0.0

## 1.0.0-next.5

### Patch Changes

- 790b4de: Fix `ReactiveSet` / `ReactiveMap` iteration methods (`keys()`, `values()`, `entries()`, `[Symbol.iterator]()`) only subscribing once the iterator was first advanced (#830).

  They were generator methods, so the `track()` call in their body did not run until the first `next()`. Creating an iterator inside a tracking scope and consuming it later (e.g. in an effect's apply phase or a `setTimeout`) registered no dependency. They are now plain methods that track immediately and return the native `Set`/`Map` iterator.

  **Behavior change:** tracking now happens when the iterator is created, not when it is consumed. Calling `set.values()` inside a tracking scope subscribes to structural changes even if the iterator is never iterated. The returned iterators are now native `SetIterator`/`MapIterator` objects rather than generator objects.

## 1.0.0-next.4

### Patch Changes

- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.
- Updated dependencies [1b703e1]
  - @solid-primitives/trigger@3.0.0-next.4

## 1.0.0-next.3

### Patch Changes

- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

- Updated dependencies [638c530]
  - @solid-primitives/trigger@3.0.0-next.3

## 1.0.0-next.2

### Patch Changes

- Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.
- Updated dependencies
  - @solid-primitives/trigger@3.0.0-next.2

## 1.0.0-next.1

### Patch Changes

- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).
- Updated dependencies [50e36c9]
  - @solid-primitives/trigger@3.0.0-next.1

## 1.0.0-next.0

### Major Changes

- 56e6762: Migrate to Solid.js v2.0 (beta.14)

  ## Breaking Changes

  **Peer dependencies**: `solid-js@^2.0.0-beta.14` and `@solidjs/web@^2.0.0-beta.14` are now required.

  - `batch` is no longer used internally — Solid 2.0 auto-batches all writes, so multiple `dirty()` calls within a single `set`, `delete`, or `clear` are naturally coalesced
  - Added `test/server.test.ts` to verify safe SSR behavior

### Patch Changes

- Updated dependencies [254a964]
  - @solid-primitives/trigger@3.0.0-next.0

## 0.8.0

### Major Changes

- Migrate to Solid.js v2.0 (beta.14). Peer dependencies are now `solid-js@^2.0.0-beta.14` and `@solidjs/web@^2.0.0-beta.14`.
- Removed internal `batch()` usage — Solid 2.0 auto-batches all signal writes.
- Added `test/server.test.ts` for SSR safety verification.

## 0.7.3

### Patch Changes

- @solid-primitives/trigger@1.2.3

## 0.7.2

### Patch Changes

- 396812d: Enable verbatimModuleSyntax -> add `type` keyword to all type imports.
- Updated dependencies [396812d]
  - @solid-primitives/trigger@1.2.2

## 0.7.1

### Patch Changes

- 53f08cc: fix: Move `"@solid-primitives/source"` export condition under import in package.json
  (Fixes #774, Fixes #749)
- Updated dependencies [53f08cc]
  - @solid-primitives/trigger@1.2.1

## 0.7.0

### Minor Changes

- 1d1c686: Avoid notifying non-existent members on Map.clear()

## 0.6.0

### Minor Changes

- ea09f71: Remove CJS support. The package is ESM only now.

### Patch Changes

- Updated dependencies [ea09f71]
  - @solid-primitives/trigger@1.2.0

## 0.5.0

### Minor Changes

- 46e4379: Fix and optimize ReactiveMap and ReactiveWeakMap (https://github.com/solidjs-community/solid-primitives/pull/704)

## 0.4.13

### Patch Changes

- Updated dependencies [32fcb81]
  - @solid-primitives/trigger@1.1.0

## 0.4.12

### Patch Changes

- 1ea2a09: Use new Map/SetIterator types

## 0.4.11

### Patch Changes

- 74db287: Correct the "homepage" field in package.json
- Updated dependencies [74db287]
  - @solid-primitives/trigger@1.0.11

## 0.4.10

### Patch Changes

- @solid-primitives/trigger@1.0.10

## 0.4.9

### Patch Changes

- d23dd74: Add type exports for cjs
- Updated dependencies [d23dd74]
  - @solid-primitives/trigger@1.0.9

## 0.4.8

### Patch Changes

- 0d0640db: Fix ReactiveMap iterators tracking

## 0.4.7

### Patch Changes

- @solid-primitives/trigger@1.0.8

## 0.4.6

### Patch Changes

- 52a00ca5: Update `ReactiveSet`/`ReactiveMap` constructors to allow passing any iterable as the initial value.

## 0.4.5

### Patch Changes

- @solid-primitives/trigger@1.0.7

## 0.4.4

### Patch Changes

- @solid-primitives/trigger@1.0.6

## 0.4.3

### Patch Changes

- 3fad3789: Revert from publishing separate server, development, and production builds that has to rely on export conditions
  to publishing a single build that can be used in any environment.
  Envs will be checked at with `isDev`and `isServer` consts exported by `"solid-js/web"` so it's still tree-shakeable.
- Updated dependencies [3fad3789]
  - @solid-primitives/trigger@1.0.3

## 0.4.2

### Patch Changes

- @solid-primitives/trigger@1.0.2

## 0.4.2-beta.0

### Patch Changes

- @solid-primitives/trigger@1.0.2-beta.0

## 0.4.1

### Patch Changes

- 865d5ee9: Fix build. (remove keepNames option)
- Updated dependencies [865d5ee9]
  - @solid-primitives/trigger@1.0.1

## 0.4.0

### Minor Changes

- d6167247: Improve `createTriggerCache` and reactive sets/maps by autocleaning signals that aren't being listened to.

### Patch Changes

- Updated dependencies [d6167247]
  - @solid-primitives/trigger@1.0.0

## 0.3.2

### Patch Changes

- @solid-primitives/trigger@0.0.4

## 0.3.1

### Patch Changes

- dd2d7d1c: Improve export conditions.
- Updated dependencies [dd2d7d1c]
  - @solid-primitives/trigger@0.0.3

## 0.3.0

### Minor Changes

- 9ed32b38: Moves trigger primitives from utils to @solid-primitives/trigger package. Better utilize WeakMaps for caching triggers.

### Patch Changes

- Updated dependencies [9ed32b38]
  - @solid-primitives/trigger@0.0.2

## 0.2.3

### Patch Changes

- b662fe9f: Improve package export contidions for SSR (node, workers, deno)
- Updated dependencies [a372d0e7]
- Updated dependencies [b662fe9f]
- Updated dependencies [abb8063c]
  - @solid-primitives/utils@3.1.0

## 0.2.2

### Patch Changes

- 7ac41ed: Update to solid-js version 1.5
- Updated dependencies [7ac41ed]
  - @solid-primitives/utils@3.0.2

## 0.2.1

### Patch Changes

- Updated dependencies [73b6a34]
  - @solid-primitives/utils@3.0.0

## Changelog up to version 0.2.0

0.0.100

Initial release of the package.

0.2.0

Deprecated `createMap` and `createWeakMap` functions, as they weren't providing any benefit over instanciating with the `new` keyword.

`ReactiveMap` and `ReactiveWeakMap` now will respect `instanceof Map/WeakMap` checks.

Internal signals will be created only if read in a tracking scope.

Remove setter function api from `.set()` method.
