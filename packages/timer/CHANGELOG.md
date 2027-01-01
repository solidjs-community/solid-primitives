# @solid-primitives/timer

## 2.0.3

### Patch Changes

- b264c63: `createTimeoutLoop` now finishes the active interval before applying a new delay, including the first interval after resuming. Setting the delay to `false` lets the pending tick run before the loop pauses.

## 2.0.2

### Patch Changes

- 6925f11: `createTimer`: keep the elapsed fraction when the delay changes again before the handler has run. An interval whose delay accessor kept running again within half of the delay never fired, and a timer that was paused twice forgot the time elapsed before the first pause. An interval that is disposed in its handler after a delay change now stops.

## 2.0.1

### Patch Changes

- eb70fe9: fix(timer): keep hydration ids aligned and start auto-starting timers in `onSettled` (#1181)

  `createTimer`, `createTimeoutLoop`, `createPausableTimer`, `createPolled`, and `createIntervalCounter` now mark client-only reactive nodes `transparent` so they take no hydration ids. When created during hydration, `createPausableTimer` starts its signals in the server's idle state and begins auto-start in `onSettled`.

## 2.0.0

### Major Changes

- 1d8ac20: Release the Solid 2.0 version of `@solid-primitives/timer` as a major.

  `1.4.5` and `1.5.0` already require `solid-js@^2.0.0` and `@solidjs/web@^2.0.0` but were published as a patch and a minor, so projects on Solid 1 that accept `^1.x` or `~1.4.x` installed a Solid 2 build next to their Solid 1 runtime (#1151). Solid 2 users should use this major. Solid 1 projects should stay on the 1.x line (`1.5.1` or `1.4.6` and later, or `1.4.4`).

  The API is unchanged from `1.5.0`.

## 1.5.0

### Minor Changes

- a176399: Add `makePausableTimer` and `createPausableTimer`: one-shot timeouts that track remaining time across pause/resume, with a reactive delay, signal accessors (`remaining`, `isActive`, `isPaused`) and an opt-in `pauseWhenHidden` option.

## 1.4.5

### Patch Changes

- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).
- c98cb2d: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.
- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.
- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

- cc30d55: `createPolled` (and `createIntervalCounter`) return the derived signal directly instead of copying it into a second signal from an effect. The copy delivered each polled value one flush late and cost two flushes per tick (reported as `EFFECT_RELAY_TEAR` with attribution enabled); consumers now see each new value in the same flush as the tick. With `options.equals: false`, consumers are now notified on every tick (previously unchanged values were still dropped by the internal derived signal, so notifications were missed). A function returned by `fn` is now delivered as the value, whereas the first value used to be the result of calling it as a signal initializer.

## 1.4.5-next.4

### Patch Changes

- cc30d55: `createPolled` (and `createIntervalCounter`) return the derived signal directly instead of copying it into a second signal from an effect. The copy delivered each polled value one flush late and cost two flushes per tick (reported as `EFFECT_RELAY_TEAR` with attribution enabled); consumers now see each new value in the same flush as the tick. With `options.equals: false`, consumers are now notified on every tick (previously unchanged values were still dropped by the internal derived signal, so notifications were missed). A function returned by `fn` is now delivered as the value, whereas the first value used to be the result of calling it as a signal initializer.

## 1.4.5-next.3

### Patch Changes

- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.

## 1.4.5-next.2

### Patch Changes

- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

## 1.4.5-next.1

### Patch Changes

- Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.

## 1.4.5-next.0

### Patch Changes

- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).

## 1.4.4

### Patch Changes

- f32f209: Update author email for David Di Biase.

## 1.4.3

### Patch Changes

- 3eec5eb: Fix passing signal options to createPolled memo to the inintialValue param.

## 1.4.2

### Patch Changes

- 396812d: Enable verbatimModuleSyntax -> add `type` keyword to all type imports.

## 1.4.1

### Patch Changes

- 53f08cc: fix: Move `"@solid-primitives/source"` export condition under import in package.json
  (Fixes #774, Fixes #749)

## 1.4.0

### Minor Changes

- ea09f71: Remove CJS support. The package is ESM only now.

## 1.3.10

### Patch Changes

- 8dfd42d: Fix createPolled firing twice initially (#632)

## 1.3.9

### Patch Changes

- 74db287: Correct the "homepage" field in package.json

## 1.3.8

### Patch Changes

- d23dd74: Add type exports for cjs

## 1.3.7

### Patch Changes

- 3fad3789: Revert from publishing separate server, development, and production builds that has to rely on export conditions
  to publishing a single build that can be used in any environment.
  Envs will be checked at with `isDev`and `isServer` consts exported by `"solid-js/web"` so it's still tree-shakeable.

## 1.3.6

### Patch Changes

- 865d5ee9: Fix build. (remove keepNames option)

## 1.3.5

### Patch Changes

- dd2d7d1c: Improve export conditions.

## 1.3.4

### Patch Changes

- b662fe9f: Improve package export contidions for SSR (node, workers, deno)

## 1.3.3

### Patch Changes

- 91060c3d: Adds a separate (NOOP) runtime for the server. — Fixes #214

## 1.3.2

### Patch Changes

- 7ac41ed: Update to solid-js version 1.5

## Changelog up to version 1.3.1

0.0.100

First commit of the timer primitive.

0.0.107

Patched an issue with clear on clean-up.

1.0.3

Release official version with CJS support.

1.1.0

Updated to Solid 1.3

1.3.0

[PR#106](https://github.com/solidjs-community/solid-primitives/pull/106)

Added [`makeTimer`](#maketimer), [`createTimeoutLoop`](#createtimeoutloop), [`createPolled`](#createpolled), [`createIntervalCounter`](#createintervalcounter), and made the timeout of [`createTimer`](#createtimer) optionally reactive.

1.3.1

[PR#113](https://github.com/solidjs-community/solid-primitives/pull/113)

Make the calc function of `createPolled` reactive
