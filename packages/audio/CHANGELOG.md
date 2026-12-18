# @solid-primitives/audio

## 3.0.1

### Patch Changes

- eb70fe9: fix(audio): keep later siblings hydrating when `createAudio` gets an accessor source (#1181)

  `createAudio(() => src)` created a client-only effect to follow the source, which took a hydration id the server never handed out, so every element rendered after it in the same component failed to hydrate. The effect is now `transparent` and takes no id.

- 576a214: Fix SSR crashes when a client-only value is read inside `<Loading>`: `createAudio`'s and `createVideo`/`createVideoPlayer`'s `duration()`, and `createSSE`'s `data()` (without `initialValue`) / `createSSEStream()`, threw `new NotReadyError("<message>")` on the server, which Solid's server renderer treats as a thenable source (`error.source?.then is not a function`). They now stay pending like a client-only source, so `<Loading>` renders its fallback and the client renders the value after hydration.
- Updated dependencies [576a214]
  - @solid-primitives/utils@7.1.1

## 3.0.0

### Major Changes

- d50d75a: Migrate to Solid.js v2.0 (beta.14)

  ## Breaking Changes

  **Peer dependencies**: `solid-js@^2.0.0-beta.14` and `@solidjs/web@^2.0.0-beta.14` are now required.

  ### `@solid-primitives/audio`
  - `isServer` now imported from `@solidjs/web`
  - Signals use `ownedWrite: true` option for derived writable signals
  - `createEffect` uses the split compute/apply form for reactive source changes
  - `duration` accessor throws `NotReadyError` until audio metadata loads, integrating with `<Loading>`. Previously returned `NaN` before load; resets to pending whenever the source changes.

    ```tsx
    // Before (Solid 1.x): duration() returned NaN before metadata loaded
    // After (Solid 2.0): wrap in <Loading> to handle the pending state
    <Loading fallback="Loading...">
      <span>{audio.duration()}s</span>
    </Loading>
    ```

  - SSR: `duration()` throws `NotReadyError` on the server (was previously `NaN`).
  - Added `test/server.test.ts` to verify safe SSR behavior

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

- d50d75a: Migrate to Solid.js v2.0 (beta.14)

  ## Breaking Changes

  **Peer dependencies**: `solid-js@^2.0.0-beta.14` and `@solidjs/web@^2.0.0-beta.14` are now required.

  ### `@solid-primitives/audio`
  - `isServer` now imported from `@solidjs/web`
  - Signals use `ownedWrite: true` option for derived writable signals
  - `createEffect` uses the split compute/apply form for reactive source changes
  - `duration` accessor throws `NotReadyError` until audio metadata loads, integrating with `<Loading>`. Previously returned `NaN` before load; resets to pending whenever the source changes.

    ```tsx
    // Before (Solid 1.x): duration() returned NaN before metadata loaded
    // After (Solid 2.0): wrap in <Loading> to handle the pending state
    <Loading fallback="Loading...">
      <span>{audio.duration()}s</span>
    </Loading>
    ```

  - SSR: `duration()` throws `NotReadyError` on the server (was previously `NaN`).
  - Added `test/server.test.ts` to verify safe SSR behavior

### Patch Changes

- Updated dependencies [89c5324]
- Updated dependencies [4a5bf32]
  - @solid-primitives/utils@7.0.0-next.0
  - @solid-primitives/static-store@1.0.0-next.0

## 2.0.0

### Major Changes

- Updated to Solid.js 2.0 API:
  - Replaced `onMount` + `onCleanup` with `onSettled` (returning cleanup function)
  - Migrated `createEffect` calls to the split compute/apply model
  - Updated peer dependency to `solid-js@^2.0.0`

## 1.4.4

### Patch Changes

- Updated dependencies [6680ab9]
  - @solid-primitives/utils@6.4.0
  - @solid-primitives/static-store@0.1.3

## 1.4.3

### Patch Changes

- f32f209: Update author email for David Di Biase.

## 1.4.2

### Patch Changes

- 396812d: Enable verbatimModuleSyntax -> add `type` keyword to all type imports.
- Updated dependencies [396812d]
  - @solid-primitives/static-store@0.1.2
  - @solid-primitives/utils@6.3.2

## 1.4.1

### Patch Changes

- 53f08cc: fix: Move `"@solid-primitives/source"` export condition under import in package.json
  (Fixes #774, Fixes #749)
- Updated dependencies [53f08cc]
  - @solid-primitives/static-store@0.1.1
  - @solid-primitives/utils@6.3.1

## 1.4.0

### Minor Changes

- ea09f71: Remove CJS support. The package is ESM only now.

### Patch Changes

- Updated dependencies [ea09f71]
  - @solid-primitives/static-store@0.1.0
  - @solid-primitives/utils@6.3.0

## 1.3.19

### Patch Changes

- Updated dependencies [56d9511]
  - @solid-primitives/static-store@0.0.9

## 1.3.18

### Patch Changes

- b993fff: Set "COMPLETE" state on "ended"

  Improved ssr support by setting the initial duration and volume to zero for `createAudio` to match the server state.

## 1.3.17

### Patch Changes

- 74db287: Correct the "homepage" field in package.json
- Updated dependencies [74db287]
  - @solid-primitives/static-store@0.0.8

## 1.3.16

### Patch Changes

- Updated dependencies [48d44c0]
  - @solid-primitives/utils@6.2.3
  - @solid-primitives/static-store@0.0.7

## 1.3.15

### Patch Changes

- d23dd74: Add type exports for cjs
- Updated dependencies [d23dd74]
  - @solid-primitives/static-store@0.0.6
  - @solid-primitives/utils@6.2.2

## 1.3.14

### Patch Changes

- Updated dependencies [92c1e5c4]
  - @solid-primitives/utils@6.2.1
  - @solid-primitives/static-store@0.0.5

## 1.3.13

### Patch Changes

- Updated dependencies [3c007b92]
  - @solid-primitives/utils@6.2.0
  - @solid-primitives/static-store@0.0.4

## 1.3.12

### Patch Changes

- Updated dependencies [2e0bcedf]
  - @solid-primitives/utils@6.1.1
  - @solid-primitives/static-store@0.0.3

## 1.3.11

### Patch Changes

- 2f6d3732: Use the static-store package for creating reactive objects. Minor overall improvements
- Updated dependencies [2f6d3732]
  - @solid-primitives/utils@6.0.0
  - @solid-primitives/static-store@0.0.2

## 1.3.10

### Patch Changes

- 3fad3789: Revert from publishing separate server, development, and production builds that has to rely on export conditions
  to publishing a single build that can be used in any environment.
  Envs will be checked at with `isDev`and `isServer` consts exported by `"solid-js/web"` so it's still tree-shakeable.
- Updated dependencies [3fad3789]
  - @solid-primitives/utils@5.5.1

## 1.3.9

### Patch Changes

- Updated dependencies [d6559a32]
  - @solid-primitives/utils@5.4.0

## 1.3.9-beta.0

### Patch Changes

- Updated dependencies [d6559a32]
  - @solid-primitives/utils@5.4.0-beta.0

## 1.3.8

### Patch Changes

- 865d5ee9: Fix build. (remove keepNames option)
- Updated dependencies [865d5ee9]
  - @solid-primitives/utils@5.2.1

## 1.3.7

### Patch Changes

- Updated dependencies [c2866ea6]
  - @solid-primitives/utils@5.0.0

## 1.3.6

### Patch Changes

- dd2d7d1c: Improve export conditions.
- Updated dependencies [dd2d7d1c]
  - @solid-primitives/utils@4.0.1

## 1.3.5

### Patch Changes

- 76ea4cef: Handle exceptions thrown during audio playback.

## 1.3.4

### Patch Changes

- Updated dependencies [9ed32b38]
  - @solid-primitives/utils@4.0.0

## 1.3.3

### Patch Changes

- b662fe9f: Improve package export contidions for SSR (node, workers, deno)
- Updated dependencies [a372d0e7]
- Updated dependencies [b662fe9f]
- Updated dependencies [abb8063c]
  - @solid-primitives/utils@3.1.0

## 1.3.2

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

Minor clean-up, added tests and released.

1.0.1

Added testing and support for srcObject.

1.1.6

Added proper SSR and CJS support.

1.1.8

Updated to Solid 1.3.

1.2.0

Major improvements to bring package in line with project standards.

1.3.0

A major refactor of the `audio` package that includes new basic and reactive primitives.
