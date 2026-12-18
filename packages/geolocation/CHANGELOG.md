# @solid-primitives/geolocation

## 3.0.1

### Patch Changes

- 576a214: Fix SSR crashes inside `<Loading>`. Without a seed, `createGeolocation` and `createGeolocationWatcher` threw `new NotReadyError("<message>")` on the server, and Solid called `.then` on that string (`error.source?.then is not a function`) when the value was read through a memo or a streamed `<Loading>`. They now stay pending like a client-only source, so `<Loading>` renders its fallback and the client resolves the position after hydration. A seeded `createGeolocation` returns one settled promise instead of a new one per read, and seeded coordinates serialize as plain data (their `toJSON` is no longer an enumerable function, which seroval rejected in stream mode).
- eb70fe9: fix(geolocation): keep later siblings hydrating (#1181)

  `createGeolocationWatcher` created a client-only effect to start and stop the watcher, which took a hydration id the server never handed out, so elements rendered after it failed to hydrate. The effect is now `transparent` and takes no id. This also fixes `createDistance` and `createWithinRadius`.

- Updated dependencies [576a214]
  - @solid-primitives/utils@7.1.1

## 3.0.0

### Major Changes

- aadb2ce: Adapt geolocation primitives for Solid 2.0 async reactivity.

  ## `createGeolocationWatcher` — breaking changes

  **Pending state via `NotReadyError` (replaces `undefined`):** `location()` now throws `NotReadyError` until the first GPS fix arrives, integrating with `<Loading>` boundaries. Previously it returned `undefined` (which was cast away) using the Solid 1.x `<Suspense>` suspension mechanism.

  ```tsx
  // Before — undefined was returned silently (Solid 1.x Suspense behavior)
  const { location } = createGeolocationWatcher(true);
  location() // undefined before first fix

  // After — throws NotReadyError (Solid 2.0 <Loading> pattern)
  const { location } = createGeolocationWatcher(true);
  location() // throws NotReadyError before first fix

  // Integrate with <Loading>:
  <Loading fallback="Acquiring GPS fix...">
    <Map lat={location().latitude} lng={location().longitude} />
  </Loading>
  ```

  **Reactive options now correctly restart the watcher:** Previously `options` was read inside the effect handler (untracked), so changing a reactive `options` accessor had no effect. The effect source now tracks both `enabled` and `options` — when `options` changes while the watcher is active, the watcher is closed and reopened with the new options.

  ## SSR stubs — breaking changes

  `createGeolocation` and `createGeolocationWatcher` now throw `NotReadyError` on the server instead of a plain `Error`. This means SSR renders show the `<Loading>` fallback (pending state) rather than hitting the `<Errored>` boundary, which is the correct behavior for client-side-only APIs that will hydrate and resolve client-side.

### Patch Changes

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
- Updated dependencies [dd165cd]
- Updated dependencies [7ee755d]
- Updated dependencies [50e36c9]
- Updated dependencies [c98cb2d]
- Updated dependencies [1b703e1]
- Updated dependencies [638c530]
- Updated dependencies [04a170e]
- Updated dependencies [b7ef2f3]
- Updated dependencies [5c23fda]
  - @solid-primitives/utils@7.0.0
  - @solid-primitives/static-store@1.0.0

## 3.0.0-next.4

### Patch Changes

- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.
- Updated dependencies [1b703e1]
  - @solid-primitives/static-store@1.0.0-next.4
  - @solid-primitives/utils@7.0.0-next.6

## 3.0.0-next.3

### Patch Changes

- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

- Updated dependencies [7ee755d]
- Updated dependencies [638c530]
  - @solid-primitives/utils@7.0.0-next.5
  - @solid-primitives/static-store@1.0.0-next.3

## 3.0.0-next.2

### Patch Changes

- Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.
- Updated dependencies
  - @solid-primitives/static-store@1.0.0-next.2
  - @solid-primitives/utils@7.0.0-next.4

## 3.0.0-next.1

### Patch Changes

- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).
- Updated dependencies [50e36c9]
  - @solid-primitives/static-store@1.0.0-next.1
  - @solid-primitives/utils@7.0.0-next.2

## 3.0.0-next.0

### Major Changes

- aadb2ce: Adapt geolocation primitives for Solid 2.0 async reactivity.

  ## `createGeolocationWatcher` — breaking changes

  **Pending state via `NotReadyError` (replaces `undefined`):** `location()` now throws `NotReadyError` until the first GPS fix arrives, integrating with `<Loading>` boundaries. Previously it returned `undefined` (which was cast away) using the Solid 1.x `<Suspense>` suspension mechanism.

  ```tsx
  // Before — undefined was returned silently (Solid 1.x Suspense behavior)
  const { location } = createGeolocationWatcher(true);
  location() // undefined before first fix

  // After — throws NotReadyError (Solid 2.0 <Loading> pattern)
  const { location } = createGeolocationWatcher(true);
  location() // throws NotReadyError before first fix

  // Integrate with <Loading>:
  <Loading fallback="Acquiring GPS fix...">
    <Map lat={location().latitude} lng={location().longitude} />
  </Loading>
  ```

  **Reactive options now correctly restart the watcher:** Previously `options` was read inside the effect handler (untracked), so changing a reactive `options` accessor had no effect. The effect source now tracks both `enabled` and `options` — when `options` changes while the watcher is active, the watcher is closed and reopened with the new options.

  ## SSR stubs — breaking changes

  `createGeolocation` and `createGeolocationWatcher` now throw `NotReadyError` on the server instead of a plain `Error`. This means SSR renders show the `<Loading>` fallback (pending state) rather than hitting the `<Errored>` boundary, which is the correct behavior for client-side-only APIs that will hydrate and resolve client-side.

### Patch Changes

- Updated dependencies [89c5324]
- Updated dependencies [4a5bf32]
  - @solid-primitives/utils@7.0.0-next.0
  - @solid-primitives/static-store@1.0.0-next.0

## 2.0.0

### Major Changes

- Updated to Solid.js 2.0 API and full primitive redesign:
  - Added `makeGeolocation(options?)` — non-reactive one-shot query returning `[query, cleanup]` tuple, no Solid owner required
  - Added `makeGeolocationWatcher(options?)` — non-reactive continuous watcher returning `[store, cleanup]` tuple, no Solid owner required
  - `createGeolocation` now returns `[Accessor<GeolocationCoordinates>, refetch]` — async memo that suspends with `<Suspense>`, re-queries when reactive `options` change or `refetch()` is called. Supports `isPending()` for background re-query indicators
  - `createGeolocationWatcher` now returns `{ location: Accessor<GeolocationCoordinates>, error: Accessor<GeolocationPositionError | null> }` — `location` suspends until the first GPS fix then updates reactively; `error` is a signal for recoverable in-component error handling
  - Replaced `createResource` with async `createMemo` + version signal
  - Replaced `createComputed` with `createEffect`
  - Updated peer dependency to `solid-js@^2.0.0`

## 1.5.4

### Patch Changes

- Updated dependencies [6680ab9]
  - @solid-primitives/utils@6.4.0
  - @solid-primitives/static-store@0.1.3

## 1.5.3

### Patch Changes

- f32f209: Update author email for David Di Biase.

## 1.5.2

### Patch Changes

- 396812d: Enable verbatimModuleSyntax -> add `type` keyword to all type imports.
- Updated dependencies [396812d]
  - @solid-primitives/static-store@0.1.2
  - @solid-primitives/utils@6.3.2

## 1.5.1

### Patch Changes

- 53f08cc: fix: Move `"@solid-primitives/source"` export condition under import in package.json
  (Fixes #774, Fixes #749)
- Updated dependencies [53f08cc]
  - @solid-primitives/static-store@0.1.1
  - @solid-primitives/utils@6.3.1

## 1.5.0

### Minor Changes

- ea09f71: Remove CJS support. The package is ESM only now.

### Patch Changes

- Updated dependencies [ea09f71]
  - @solid-primitives/static-store@0.1.0
  - @solid-primitives/utils@6.3.0

## 1.4.15

### Patch Changes

- Updated dependencies [56d9511]
  - @solid-primitives/static-store@0.0.9

## 1.4.14

### Patch Changes

- 74db287: Correct the "homepage" field in package.json
- Updated dependencies [74db287]
  - @solid-primitives/static-store@0.0.8

## 1.4.13

### Patch Changes

- Updated dependencies [48d44c0]
  - @solid-primitives/utils@6.2.3
  - @solid-primitives/static-store@0.0.7

## 1.4.12

### Patch Changes

- d23dd74: Add type exports for cjs
- Updated dependencies [d23dd74]
  - @solid-primitives/static-store@0.0.6
  - @solid-primitives/utils@6.2.2

## 1.4.11

### Patch Changes

- Updated dependencies [92c1e5c4]
  - @solid-primitives/utils@6.2.1
  - @solid-primitives/static-store@0.0.5

## 1.4.10

### Patch Changes

- Updated dependencies [3c007b92]
  - @solid-primitives/utils@6.2.0
  - @solid-primitives/static-store@0.0.4

## 1.4.9

### Patch Changes

- Updated dependencies [2e0bcedf]
  - @solid-primitives/utils@6.1.1
  - @solid-primitives/static-store@0.0.3

## 1.4.8

### Patch Changes

- 2f6d3732: Use the static-store package for creating reactive objects. Minor overall improvements
- Updated dependencies [2f6d3732]
  - @solid-primitives/utils@6.0.0
  - @solid-primitives/static-store@0.0.2

## 1.4.7

### Patch Changes

- 3fad3789: Revert from publishing separate server, development, and production builds that has to rely on export conditions
  to publishing a single build that can be used in any environment.
  Envs will be checked at with `isDev`and `isServer` consts exported by `"solid-js/web"` so it's still tree-shakeable.
- Updated dependencies [3fad3789]
  - @solid-primitives/utils@5.5.1

## 1.4.6

### Patch Changes

- Updated dependencies [d6559a32]
  - @solid-primitives/utils@5.4.0

## 1.4.6-beta.0

### Patch Changes

- Updated dependencies [d6559a32]
  - @solid-primitives/utils@5.4.0-beta.0

## 1.4.5

### Patch Changes

- 865d5ee9: Fix build. (remove keepNames option)
- Updated dependencies [865d5ee9]
  - @solid-primitives/utils@5.2.1

## 1.4.4

### Patch Changes

- Updated dependencies [c2866ea6]
  - @solid-primitives/utils@5.0.0

## 1.4.3

### Patch Changes

- dd2d7d1c: Improve export conditions.
- Updated dependencies [dd2d7d1c]
  - @solid-primitives/utils@4.0.1

## 1.4.2

### Patch Changes

- Updated dependencies [9ed32b38]
  - @solid-primitives/utils@4.0.0

## 1.4.1

### Patch Changes

- b662fe9f: Improve package export contidions for SSR (node, workers, deno)
- Updated dependencies [a372d0e7]
- Updated dependencies [b662fe9f]
- Updated dependencies [abb8063c]
  - @solid-primitives/utils@3.1.0

## 1.4.0

### Minor Changes

- 6fcf348: Adjustments to support Solid 1.5

### Patch Changes

- 7ac41ed: Update to solid-js version 1.5
- Updated dependencies [7ac41ed]
  - @solid-primitives/utils@3.0.2

## 1.3.1

### Patch Changes

- Updated dependencies [73b6a34]
  - @solid-primitives/utils@3.0.0

## Changelog up to version 1.3.0

0.0.100

Pulling an early release of the package together and preparing for 1.0.0 release. No changes.

1.0.0

Added testing, improved types, changed name of createGeolocationWatcher to createGeolocationMonitor.

1.0.6

Published with CJS and SSR support.

1.0.7

Changed to peerDependencies and updated to latest Solid.

1.1.1

Improved tests and type dependencies.

1.2.0

Additional clean-up and tests improvements.

1.3.0

Upgraded to latest version of Solid and our Primitives standards.
