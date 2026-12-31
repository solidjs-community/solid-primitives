# @solid-primitives/utils

## 7.1.4

### Patch Changes

- b7b08e1: `add` no longer prefixes concatenated strings with `"0"`: `add("a", "b")` now returns `"ab"`.

## 7.1.3

### Patch Changes

- 89473df: Fix invalid hex strings for colors with fractional channels, such as `rgb(50% 50% 50%)`.
- f4b29dc: Fix `sortBy` with multiple keys giving priority to the last key instead of the first.

## 7.1.2

### Patch Changes

- b0f8e10: Fix `remove` dropping the last item when the array doesn't contain the item to remove.

## 7.1.1

### Patch Changes

- 576a214: Add internal `readClientOnly` server stub for sibling primitives whose values only exist in the browser. It suspends the way Solid's `ssrSource: "client"` sources do (`<Loading>` renders its fallback during SSR and the client renders the value after hydration), replacing `throw new NotReadyError("message")` which crashes the server renderer.

## 7.1.0

### Minor Changes

- 1cf5176: Add `afterHydration(fn)`, which runs `fn` once in the next animation frame (a macrotask in a hidden document), and use it in `createHydratableSignal`.

  `createHydratableSignal` used `onSettled` to replace the server value, but during hydration `onSettled` runs synchronously inside `hydrate()`, so a DOM read in `update` (sizes, `matchMedia`, `getComputedStyle`) forced a style and layout flush partway through hydration. `update` now runs in the next frame, which comes after that hydration pass and before the next paint. It doesn't wait for other streamed `<Loading>` boundaries, and it doesn't overwrite a value written through the returned setter before then. `afterHydration` creates no owner, so it doesn't consume a hydration id.

## 7.0.1

### Patch Changes

- b8a7727: Fix `asArray` dropping falsy values that are not nullish: `asArray(0)`, `asArray("")` and `asArray(false)` returned `[]` instead of `[0]`, `[""]` and `[false]`.

## 7.0.0

### Major Changes

- 4a5bf32: Migrate to Solid.js v2.0 (beta.14)

  ## Breaking Changes

  **Peer dependency**: `solid-js@^2.0.0-beta.14` and `@solidjs/web@^2.0.0-beta.14` are now required.

  ### `@solid-primitives/media`
  - `isServer` now imported from `@solidjs/web` (not `solid-js/web`)
  - Requires Solid.js v2 — `classList` is replaced by `class` with object/array forms in consuming code

  ### `@solid-primitives/utils`
  - `isServer` import moved from `solid-js/web` to `@solidjs/web`
  - `createHydratableSignal`: uses `onSettled` (was `onMount`) and `sharedConfig.hydrating` (was `sharedConfig.context`) for hydration detection
  - `INTERNAL_OPTIONS`: `{ internal: true }` changed to `{ pureWrite: true }` to match Solid 2.0 `SignalOptions`
  - `defaultEquals` now aliases `isEqual` (was `equalFn`)
  - `defer`: `AccessorArray<S>` type replaced with `Accessor<S>[]` (type was removed in Solid 2.0)

  ### `@solid-primitives/static-store`
  - `isServer` import moved from `solid-js/web` to `@solidjs/web`
  - `createStaticStore`: uses `getObserver` (was `getListener`) and `{ pureWrite: true }` (was `{ internal: true }`)
  - Removed explicit `batch()` calls — updates are automatically batched in Solid 2.0
  - `createHydratableStaticStore`: uses `onSettled` (was `onMount`) and `sharedConfig.hydrating` (was `sharedConfig.context`)

  ### `@solid-primitives/rootless`
  - `isServer` import moved from `solid-js/web` to `@solidjs/web`
  - `createHydratableSingletonRoot`: uses `sharedConfig.hydrating` (was `sharedConfig.context`)
  - `createRootPool`: removed `batch()` calls — Solid 2.0 auto-batches on microtasks

  ### `@solid-primitives/event-listener`
  - `isServer` import moved from `solid-js/web` to `@solidjs/web` across all source files
  - `createEventListener` and `createRenderEffect` converted to split compute/apply effect pattern required by Solid 2.0
  - `eventListener` directive converted to split effect pattern; cleanup is returned from apply phase instead of using `onCleanup`

### Minor Changes

- 89c5324: new wrapSetter primitive to wrap the setters of signals and stores
- 7ee755d: Stop writing signals during server renders, and ship ref-factory forms of the remaining `use:`-shaped directives.

  Solid 2 (`2.0.0-rc.1`+) flags a signal or store setter that runs during a server render (`SERVER_WRITE`): the write lands as inert data today and will throw in a later release. Eight primitives still did this:

  - `@solid-primitives/utils`: new `createServerSafeSignal(value, options)` — `createSignal` on the client; on the server the signal is still created (so hydration ids stay aligned) but reads and writes go to a plain box. For primitives that hold interactive state with no async source.
  - `@solid-primitives/analytics`, `@solid-primitives/list-state`, `@solid-primitives/queue`, and `createInfiniteScroll` in `@solid-primitives/pagination`: internal state uses `createServerSafeSignal`.
  - `@solid-primitives/controlled-signal`: on the server an uncontrolled write lands in a plain override instead of the signal; reads and `onChange` behave as before.
  - `@solid-primitives/date`: `createCountdown` is now a derived store (`createStore(fn, seed)`) instead of a render effect writing into one — the shape upstream prescribes.
  - `@solid-primitives/masonry`: the one-shot signal that wired items to the layout memo is a plain variable.
  - `@solid-primitives/pagination`: `createPagination` no longer reads its options at the top level of the calling component (`STRICT_READ_UNTRACKED`).
  - `@solid-primitives/tween`: the effect's apply phase reads the current value with `untrack` (`STRICT_READ_UNTRACKED`).

  `@solid-primitives/event-listener` and `@solid-primitives/pointer`: `eventListener`, `pointerPosition` and `pointerHover` now return a ref callback when called with props alone — `<button ref={eventListener(["click", onClick])} />`, `<div ref={pointerHover(setHovering)} />` — matching the `ref` directive shape Solid 2 replaced `use:` with. The two-argument `(el, props)` form still works.

- b7ef2f3: Add `globalRegistry(key, init)` — returns a singleton value keyed by `key` on `globalThis` (via `Symbol.for`), shared across every copy of the calling module loaded in the same JS realm. Use it instead of a plain module-scope `let`/`const` for state (ref-counts, active-instance stacks) that must stay consistent even if the app's dependency graph ends up with more than one installed copy of a package.

### Patch Changes

- 5fc4efa: Fix named imports breaking under Rolldown (Vite 8+ / Storybook 10.4.6+) bundlers.

  These packages re-export their public API via `export * from "./x.js"` barrels. Rollup resolves named imports through these at link time, but Rolldown's static analysis doesn't reliably follow `export *` for named-export resolution, causing errors like:

  ```
  "createEventListener" is not exported by "@solid-primitives/event-listener/dist/index.js"
  ```

  The build now also emits explicit `export { name } from "./x.js"` lines for every runtime export reachable through a barrel's `export *`, derived automatically from each submodule's compiled output — so `dist/` is bundler-agnostic regardless of how a given tool resolves star re-exports.

- dd165cd: Make client-only effects transparent to Solid 2 hydration and call hydratable helpers’ onSettled on both server and client so later nodes bind correctly.
- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).
- c98cb2d: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.
- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.
- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

- 04a170e: Import `sharedConfig` and `createOwner` from `solid-js/internal`, where `solid-js@2.0.0` declares them. They resolve to the same objects as before; this only fixes type resolution (and the JSR type check).
- 5c23fda: Fix `withAccess` calling its callback with `undefined` or `null`. The check was `typeof _value != null`, which is always true, so the value was never skipped.

## 7.0.0-next.8

### Patch Changes

- 5c23fda: Fix `withAccess` calling its callback with `undefined` or `null`. The check was `typeof _value != null`, which is always true, so the value was never skipped.

## 7.0.0-next.7

### Patch Changes

- dd165cd: Make client-only effects transparent to Solid 2 hydration and call hydratable helpers’ onSettled on both server and client so later nodes bind correctly.

## 7.0.0-next.6

### Patch Changes

- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.

## 7.0.0-next.5

### Minor Changes

- 7ee755d: Stop writing signals during server renders, and ship ref-factory forms of the remaining `use:`-shaped directives.

  Solid 2 (`2.0.0-rc.1`+) flags a signal or store setter that runs during a server render (`SERVER_WRITE`): the write lands as inert data today and will throw in a later release. Eight primitives still did this:

  - `@solid-primitives/utils`: new `createServerSafeSignal(value, options)` — `createSignal` on the client; on the server the signal is still created (so hydration ids stay aligned) but reads and writes go to a plain box. For primitives that hold interactive state with no async source.
  - `@solid-primitives/analytics`, `@solid-primitives/list-state`, `@solid-primitives/queue`, and `createInfiniteScroll` in `@solid-primitives/pagination`: internal state uses `createServerSafeSignal`.
  - `@solid-primitives/controlled-signal`: on the server an uncontrolled write lands in a plain override instead of the signal; reads and `onChange` behave as before.
  - `@solid-primitives/date`: `createCountdown` is now a derived store (`createStore(fn, seed)`) instead of a render effect writing into one — the shape upstream prescribes.
  - `@solid-primitives/masonry`: the one-shot signal that wired items to the layout memo is a plain variable.
  - `@solid-primitives/pagination`: `createPagination` no longer reads its options at the top level of the calling component (`STRICT_READ_UNTRACKED`).
  - `@solid-primitives/tween`: the effect's apply phase reads the current value with `untrack` (`STRICT_READ_UNTRACKED`).

  `@solid-primitives/event-listener` and `@solid-primitives/pointer`: `eventListener`, `pointerPosition` and `pointerHover` now return a ref callback when called with props alone — `<button ref={eventListener(["click", onClick])} />`, `<div ref={pointerHover(setHovering)} />` — matching the `ref` directive shape Solid 2 replaced `use:` with. The two-argument `(el, props)` form still works.

### Patch Changes

- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

## 7.0.0-next.4

### Patch Changes

- Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.

## 7.0.0-next.3

### Minor Changes

- b7ef2f3: Add `globalRegistry(key, init)` — returns a singleton value keyed by `key` on `globalThis` (via `Symbol.for`), shared across every copy of the calling module loaded in the same JS realm. Use it instead of a plain module-scope `let`/`const` for state (ref-counts, active-instance stacks) that must stay consistent even if the app's dependency graph ends up with more than one installed copy of a package.

## 7.0.0-next.2

### Patch Changes

- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).

## 7.0.0-next.1

### Patch Changes

- 5fc4efa: Fix named imports breaking under Rolldown (Vite 8+ / Storybook 10.4.6+) bundlers.

  These packages re-export their public API via `export * from "./x.js"` barrels. Rollup resolves named imports through these at link time, but Rolldown's static analysis doesn't reliably follow `export *` for named-export resolution, causing errors like:

  ```
  "createEventListener" is not exported by "@solid-primitives/event-listener/dist/index.js"
  ```

  The build now also emits explicit `export { name } from "./x.js"` lines for every runtime export reachable through a barrel's `export *`, derived automatically from each submodule's compiled output — so `dist/` is bundler-agnostic regardless of how a given tool resolves star re-exports.

## 7.0.0-next.0

### Major Changes

- 4a5bf32: Migrate to Solid.js v2.0 (beta.14)

  ## Breaking Changes

  **Peer dependency**: `solid-js@^2.0.0-beta.14` and `@solidjs/web@^2.0.0-beta.14` are now required.

  ### `@solid-primitives/media`
  - `isServer` now imported from `@solidjs/web` (not `solid-js/web`)
  - Requires Solid.js v2 — `classList` is replaced by `class` with object/array forms in consuming code

  ### `@solid-primitives/utils`
  - `isServer` import moved from `solid-js/web` to `@solidjs/web`
  - `createHydratableSignal`: uses `onSettled` (was `onMount`) and `sharedConfig.hydrating` (was `sharedConfig.context`) for hydration detection
  - `INTERNAL_OPTIONS`: `{ internal: true }` changed to `{ pureWrite: true }` to match Solid 2.0 `SignalOptions`
  - `defaultEquals` now aliases `isEqual` (was `equalFn`)
  - `defer`: `AccessorArray<S>` type replaced with `Accessor<S>[]` (type was removed in Solid 2.0)

  ### `@solid-primitives/static-store`
  - `isServer` import moved from `solid-js/web` to `@solidjs/web`
  - `createStaticStore`: uses `getObserver` (was `getListener`) and `{ pureWrite: true }` (was `{ internal: true }`)
  - Removed explicit `batch()` calls — updates are automatically batched in Solid 2.0
  - `createHydratableStaticStore`: uses `onSettled` (was `onMount`) and `sharedConfig.hydrating` (was `sharedConfig.context`)

  ### `@solid-primitives/rootless`
  - `isServer` import moved from `solid-js/web` to `@solidjs/web`
  - `createHydratableSingletonRoot`: uses `sharedConfig.hydrating` (was `sharedConfig.context`)
  - `createRootPool`: removed `batch()` calls — Solid 2.0 auto-batches on microtasks

  ### `@solid-primitives/event-listener`
  - `isServer` import moved from `solid-js/web` to `@solidjs/web` across all source files
  - `createEventListener` and `createRenderEffect` converted to split compute/apply effect pattern required by Solid 2.0
  - `eventListener` directive converted to split effect pattern; cleanup is returned from apply phase instead of using `onCleanup`

### Minor Changes

- 89c5324: new wrapSetter primitive to wrap the setters of signals and stores

## 6.4.0

### Minor Changes

- 6680ab9: Add string transform utilities: `json`, `ndjson`, `lines`, `number`, `safe`, `pipe`.

  These are `(string) => T` transform functions useful as the `transform` option for SSE, WebSocket, and similar streaming primitives.

## 6.3.2

### Patch Changes

- 396812d: Enable verbatimModuleSyntax -> add `type` keyword to all type imports.

## 6.3.1

### Patch Changes

- 53f08cc: fix: Move `"@solid-primitives/source"` export condition under import in package.json
  (Fixes #774, Fixes #749)

## 6.3.0

### Minor Changes

- ea09f71: Remove CJS support. The package is ESM only now.

## 6.2.3

### Patch Changes

- 48d44c0: Remove unused type exports in utils (`ResolvedJSXElement` and `ResolvedChildren`)

## 6.2.2

### Patch Changes

- d23dd74: Add type exports for cjs

## 6.2.1

### Patch Changes

- 92c1e5c4: Deprecate and replace `defaultEquals` with `equalFn` from "solid-js"

## 6.2.0

### Minor Changes

- 3c007b92: Add more of common constants to utils

## 6.1.1

### Patch Changes

- 2e0bcedf: Don't call the next createMicrotask callback if cleanup happens

## 6.1.0

### Minor Changes

- 1edee005: Moves the exiting immutable helpers from the `immutable` package to `utils/immutable` submodule.

  The immutable package is replaced with a new `createImmutable` primitive for creating stores derived from immutable structures. (issue #140)

- 6415f2ba: Add `NoInfer` type

## 6.0.0

### Major Changes

- 2f6d3732: Move createStaticStore to a separate `static-store` package.

## 5.5.2

### Patch Changes

- 83843698: Use `!isServer && DEV` for checking development env to support versions prior to 1.6.12

## 5.5.1

### Patch Changes

- 3fad3789: Revert from publishing separate server, development, and production builds that has to rely on export conditions
  to publishing a single build that can be used in any environment.
  Envs will be checked at with `isDev`and `isServer` consts exported by `"solid-js/web"` so it's still tree-shakeable.

## 5.5.0

### Minor Changes

- 464248f7: Add `createHydratableSignal` (deprecated createHydrateSignal) and `createHydratableStore`

## 5.4.0

### Minor Changes

- d6559a32: Export `ResolvedJSXElement` and `ResolvedChildren` types from utils

## 5.4.0-beta.0

### Minor Changes

- d6559a32: Export `ResolvedJSXElement` and `ResolvedChildren` types from utils

## 5.3.0

### Minor Changes

- ddc12685: Add `reverseChain` util as an alternative to `chain`

## 5.2.1

### Patch Changes

- 865d5ee9: Fix build. (remove keepNames option)

## 5.2.0

### Minor Changes

- 646f576a: Add `createHydrateSignal` primitive to utils and fix hydration issues

## 5.1.1

### Patch Changes

- 22f78f52: Improve the Narrow type

## 5.1.0

### Minor Changes

- c1538561: Add Narrow type utility.

## 5.0.0

### Major Changes

- c2866ea6: Add `defer`, remove `createProxy` and `forEachEntry`, rename `onRootCleanup` to `tryOnCleanup` and `SetterValue` to `SetterParam`.

## 4.0.1

### Patch Changes

- dd2d7d1c: Improve export conditions.

## 4.0.0

### Major Changes

- 9ed32b38: Moves trigger primitives from utils to @solid-primitives/trigger package. Better utilize WeakMaps for caching triggers.

## 3.1.0

### Minor Changes

- a372d0e7: Remove `warn` and `noop` functions.

### Patch Changes

- b662fe9f: Improve package export contidions for SSR (node, workers, deno)
- abb8063c: Remove `forEachEntry` utility

## 3.0.2

### Patch Changes

- 7ac41ed: Update to solid-js version 1.5

## 3.0.1

### Patch Changes

- 555e973: add "readonly" to handleDiffArray array arguments

## 3.0.0

### Major Changes

- 73b6a34: rename `until` -> `promise` package & move `raceTimeout` and `promiseTimeout` to `promise` package

## Changelog up to version 2.2.1

0.0.100

First commit of the timer primitive.

0.0.250

Republished version with better ESM support and build tooling.

0.0.260

Added comments for util methods.

0.1.0

Add `/fp` and `/setter` export entries. Add `destore` and `raceTimeout` util. More jsdoc.

0.1.2

Updated to Solid 1.3

0.1.3

Minor upgrades.
