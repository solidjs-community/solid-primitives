# @solid-primitives/devices

## 3.1.0

### Minor Changes

- 757cd51: Add shared singleton-root primitives `useDevices`, `useMicrophones`, `useSpeakers`, and `useCameras` so multiple consumers share a single `devicechange` listener and device enumeration.

## 3.0.1

### Patch Changes

- 981af17: Declare `@solidjs/web` as a peer dependency so the build keeps it external. It was only a devDependency, so the browser build of `@solidjs/web` was bundled into `dist` with `isServer = false` baked in, and the primitives ran client code on the server.
- eb70fe9: fix(devices): stop crashing server renders and keep later siblings hydrating (#1181)

  The published build bundled a browser copy of `@solidjs/web`, so the server ran the client code path and crashed on `navigator.mediaDevices`. `@solidjs/web` is now a peer dependency, as in the other packages, and the server returns an empty list again. The client-only filter memos behind `createMicrophones`, `createSpeakers` and `createCameras` are now `transparent`, so they take no hydration id and later siblings hydrate cleanly.

## 3.0.0

### Major Changes

- 8b5c942: Migrate to Solid.js v2.0 (beta.14). `createAccelerometer` and `createGyroscope` have been moved to the new `@solid-primitives/sensors` package.

  Breaking changes:
  - `solid-js` peer dependency updated to `^2.0.0-beta.14`
  - `@solidjs/web` is now a required peer dependency
  - `createAccelerometer` removed — use `@solid-primitives/sensors` instead
  - `createGyroscope` removed — use `@solid-primitives/sensors` instead
  - `createMemo` initialValue arg removed (Solid 2.0 API change)
  - `isServer` imported from `@solidjs/web`
  - `createStore` imported from `solid-js` (not `solid-js/store`)

### Patch Changes

- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).
- c98cb2d: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.
- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.
- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

## 3.0.0-next.4

### Patch Changes

- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.

## 3.0.0-next.3

### Patch Changes

- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

## 3.0.0-next.2

### Patch Changes

- Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.

## 3.0.0-next.1

### Patch Changes

- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).

## 3.0.0-next.0

### Major Changes

- 8b5c942: Migrate to Solid.js v2.0 (beta.14). `createAccelerometer` and `createGyroscope` have been moved to the new `@solid-primitives/sensors` package.

  Breaking changes:

  - `solid-js` peer dependency updated to `^2.0.0-beta.14`
  - `@solidjs/web` is now a required peer dependency
  - `createAccelerometer` removed — use `@solid-primitives/sensors` instead
  - `createGyroscope` removed — use `@solid-primitives/sensors` instead
  - `createMemo` initialValue arg removed (Solid 2.0 API change)
  - `isServer` imported from `@solidjs/web`
  - `createStore` imported from `solid-js` (not `solid-js/store`)

## 1.3.1

### Patch Changes

- 53f08cc: fix: Move `"@solid-primitives/source"` export condition under import in package.json
  (Fixes #774, Fixes #749)

## 1.3.0

### Minor Changes

- ea09f71: Remove CJS support. The package is ESM only now.

## 1.2.6

### Patch Changes

- 74db287: Correct the "homepage" field in package.json

## 1.2.5

### Patch Changes

- d23dd74: Add type exports for cjs

## 1.2.4

### Patch Changes

- 3fad3789: Revert from publishing separate server, development, and production builds that has to rely on export conditions
  to publishing a single build that can be used in any environment.
  Envs will be checked at with `isDev`and `isServer` consts exported by `"solid-js/web"` so it's still tree-shakeable.

## 1.2.3

### Patch Changes

- 865d5ee9: Fix build. (remove keepNames option)

## 1.2.2

### Patch Changes

- dd2d7d1c: Improve export conditions.

## 1.2.1

### Patch Changes

- b662fe9f: Improve package export contidions for SSR (node, workers, deno)

## 1.2.0

### Minor Changes

- fe034aaa: Implemented createAccelerometer and createGyroscope

## 1.1.1

### Patch Changes

- 7ac41ed: Update to solid-js version 1.5

## Changelog up to version 1.1.0

0.0.100

Initial release loosely adapted from https://github.com/microcipcip/vue-use-kit/blob/master/src/functions/useMediaDevices/useMediaDevices.ts.

1.0.1

Released official version, CJS and updated to Stage 3

1.0.3

Add proper build process and clean up docs. Added SSR and CJS support.

1.0.4

Updated to latest Solid.
