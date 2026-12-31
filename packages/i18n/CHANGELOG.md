# @solid-primitives/i18n

## 3.0.3

### Patch Changes

- cc24000: `translator` now finds keys that start with a dot, like `".NET developer"`, and passes them unchanged to `onMissingKey`.

## 3.0.2

### Patch Changes

- 15defb7: resolveTemplate: replace placeholders in a single pass with literal values so `$` replacement patterns (`$$`, `$&`, `$'`, `` $` ``), placeholders inside values, and regex characters in keys are not misinterpreted.

## 3.0.1

### Patch Changes

- 940c9b2: Fix two CodeQL code scanning alerts.

  - `@solid-primitives/i18n`: `richText` no longer takes quadratic time on strings with many unclosed tags such as `<a><a><a>…` (polynomial ReDoS). It now finds tags linearly with the same output, and a tag named after an inherited `Object` property such as `<constructor>` is no longer called as a renderer.
  - `@solid-primitives/sse`: the worker handler only calls a stored cleanup function when it is one, so a hostile connection id in a `postMessage` can't trigger an unexpected call.

## 3.0.0

### Major Changes

- 8a0f3dc: Migrate to Solid.js v2.0 (beta.14)

  ## Breaking Changes

  **Peer dependency**: `solid-js@^2.0.0-beta.14` is now required.

  ### `@solid-primitives/i18n`
  - `createResource` is removed in Solid 2.0 — use `createMemo` with an async function for dynamic dictionary loading, or a synchronous `createMemo` for static dictionaries
  - `Suspense` is replaced by `Loading` from `solid-js` for wrapping async dictionary reads
  - `useTransition` is removed — use `isPending()` from `solid-js` to observe transition state
  - `onMount` replaced by `onSettled` for post-hydration lifecycle callbacks
  - `createEffect` now requires the split compute/apply form: `createEffect(compute, effect)` — single-argument usage is no longer supported
  - The `jsx` entry in test dictionaries no longer returns JSX elements; the test helper `setup.tsx` is renamed to `setup.ts` with plain object returns

### Minor Changes

- 2c46ed3: Add an optional `onMissingKey` third argument to `translator()`, called when the dictionary is loaded but has no value at the requested path — as opposed to when the dictionary itself isn't available yet, which still resolves to `undefined` regardless (resolves #765). Also export `missingKeyAsPath`, a ready-made handler that falls back to the requested path itself (e.g. `"food.meat"`), making missing translations visible in the UI instead of silently rendering blank. The default behavior (no handler passed) is unchanged — missing keys still resolve to `undefined`, matching the existing `NullableTranslator`/`scopedTranslator` documented behavior — so this is purely additive and opt-in.
- c29c40c: Add rich text support for translations that need to embed JSX (links, formatted text, etc.), resolving #715.

  - `resolveRichTemplate` — a `resolveTemplate` variant that accepts JSX values (not just strings) in `{{ placeholder }}` substitutions, returning a plain string when every value is a string, or JSX otherwise.
  - `richText(string, tags)` — resolves `<tag>content</tag>` markup in an already-resolved string into JSX, by calling the matching renderer in `tags` with the tag's inner content. Meant to be composed with `resolveTemplate`/`resolveRichTemplate` for `{{ }}` variables. Tag names aren't type-checked against `tags`; an unmapped tag logs a dev-only warning and renders its contents as plain text (stripped from production builds).
  - `BaseTemplateArgs` is widened from `Record<string, string | number | boolean>` to `Record<string, unknown>` to allow JSX (or any other value) as a template argument. This is additive and doesn't change any existing behavior — the built-in `resolveTemplate` still stringifies its arguments the same way it always has.
  - New peer dependency: `@solidjs/web@^2.0.0-beta.15` (previously only `solid-js` was required), needed for the `JSX.Element` type and the dev-only warning.

  The existing pattern of dictionary entries as plain functions returning JSX (e.g. `hello: (name) => <>Hi {name}</>`) already worked before this change and remains the recommended approach for dictionaries fully owned in TS/TSX — the additions here are for dictionaries loaded as translated strings (e.g. from JSON).

- 790b4de: `onMissingKey` handlers now also receive the arguments passed to the translator after the path, and a new `missingKeyAsTemplate(resolveTemplate)` handler resolves the missing path itself as a template. Together they support using source-language text as keys — `t("Hello {{ name }}!", { name })` — with the source text as the fallback and other locales' dictionaries keyed by that text, with no key extraction or build tooling required (related to #493). Existing handlers are unaffected; the extra arguments are ignored by handlers that only take `path`.

  The translator now looks up only a dictionary's own keys, so inherited names such as `"toString"` count as missing instead of resolving to `Object.prototype` methods.

### Patch Changes

- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).
- c98cb2d: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.
- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.
- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

## 3.0.0-next.7

### Minor Changes

- 790b4de: `onMissingKey` handlers now also receive the arguments passed to the translator after the path, and a new `missingKeyAsTemplate(resolveTemplate)` handler resolves the missing path itself as a template. Together they support using source-language text as keys — `t("Hello {{ name }}!", { name })` — with the source text as the fallback and other locales' dictionaries keyed by that text, with no key extraction or build tooling required (related to #493). Existing handlers are unaffected; the extra arguments are ignored by handlers that only take `path`.

  The translator now looks up only a dictionary's own keys, so inherited names such as `"toString"` count as missing instead of resolving to `Object.prototype` methods.

## 3.0.0-next.6

### Patch Changes

- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.

## 3.0.0-next.5

### Patch Changes

- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

## 3.0.0-next.4

### Patch Changes

- Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.

## 3.0.0-next.3

### Patch Changes

- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).

## 3.0.0-next.2

### Minor Changes

- c29c40c: Add rich text support for translations that need to embed JSX (links, formatted text, etc.), resolving #715.

  - `resolveRichTemplate` — a `resolveTemplate` variant that accepts JSX values (not just strings) in `{{ placeholder }}` substitutions, returning a plain string when every value is a string, or JSX otherwise.
  - `richText(string, tags)` — resolves `<tag>content</tag>` markup in an already-resolved string into JSX, by calling the matching renderer in `tags` with the tag's inner content. Meant to be composed with `resolveTemplate`/`resolveRichTemplate` for `{{ }}` variables. Tag names aren't type-checked against `tags`; an unmapped tag logs a dev-only warning and renders its contents as plain text (stripped from production builds).
  - `BaseTemplateArgs` is widened from `Record<string, string | number | boolean>` to `Record<string, unknown>` to allow JSX (or any other value) as a template argument. This is additive and doesn't change any existing behavior — the built-in `resolveTemplate` still stringifies its arguments the same way it always has.
  - New peer dependency: `@solidjs/web@^2.0.0-beta.15` (previously only `solid-js` was required), needed for the `JSX.Element` type and the dev-only warning.

  The existing pattern of dictionary entries as plain functions returning JSX (e.g. `hello: (name) => <>Hi {name}</>`) already worked before this change and remains the recommended approach for dictionaries fully owned in TS/TSX — the additions here are for dictionaries loaded as translated strings (e.g. from JSON).

## 3.0.0-next.1

### Minor Changes

- 2c46ed3: Add an optional `onMissingKey` third argument to `translator()`, called when the dictionary is loaded but has no value at the requested path — as opposed to when the dictionary itself isn't available yet, which still resolves to `undefined` regardless (resolves #765). Also export `missingKeyAsPath`, a ready-made handler that falls back to the requested path itself (e.g. `"food.meat"`), making missing translations visible in the UI instead of silently rendering blank. The default behavior (no handler passed) is unchanged — missing keys still resolve to `undefined`, matching the existing `NullableTranslator`/`scopedTranslator` documented behavior — so this is purely additive and opt-in.

## 3.0.0-next.0

### Major Changes

- 8a0f3dc: Migrate to Solid.js v2.0 (beta.14)

  ## Breaking Changes

  **Peer dependency**: `solid-js@^2.0.0-beta.14` is now required.

  ### `@solid-primitives/i18n`
  - `createResource` is removed in Solid 2.0 — use `createMemo` with an async function for dynamic dictionary loading, or a synchronous `createMemo` for static dictionaries
  - `Suspense` is replaced by `Loading` from `solid-js` for wrapping async dictionary reads
  - `useTransition` is removed — use `isPending()` from `solid-js` to observe transition state
  - `onMount` replaced by `onSettled` for post-hydration lifecycle callbacks
  - `createEffect` now requires the split compute/apply form: `createEffect(compute, effect)` — single-argument usage is no longer supported
  - The `jsx` entry in test dictionaries no longer returns JSX elements; the test helper `setup.tsx` is renamed to `setup.ts` with plain object returns

## 2.2.1

### Patch Changes

- 53f08cc: fix: Move `"@solid-primitives/source"` export condition under import in package.json
  (Fixes #774, Fixes #749)

## 2.2.0

### Minor Changes

- ea09f71: Remove CJS support. The package is ESM only now.

## 2.1.1

### Patch Changes

- 74db287: Correct the "homepage" field in package.json

## 2.1.0

### Minor Changes

- 0e684b5: Add support for Generic Template Resolvers

## 2.0.1

### Patch Changes

- d23dd74: Add type exports for cjs

## 2.0.0

### Major Changes

- 637f383c: BREAKING: Rework the API.

  Please refer to the [README](https://github.com/solidjs-community/solid-primitives/tree/main/packages/i18n#readme) for the new API.

## 1.4.1

### Patch Changes

- 63a20689: Add support for translations with dot

## 1.4.0

### Minor Changes

- 9e3a57ed: Add better typing for `useI18n` and `useScopedI18n`

## 1.3.0

### Minor Changes

- c0e23e82: Add `useScopedI18n` helper for creating a module-specific translate

## 1.2.4

### Patch Changes

- 83843698: Use `!isServer && DEV` for checking development env to support versions prior to 1.6.12

## 1.2.3

### Patch Changes

- 3fad3789: Revert from publishing separate server, development, and production builds that has to rely on export conditions
  to publishing a single build that can be used in any environment.
  Envs will be checked at with `isDev`and `isServer` consts exported by `"solid-js/web"` so it's still tree-shakeable.
- Updated dependencies [3fad3789]
  - @solid-primitives/context@0.2.1

## 1.2.2

### Patch Changes

- Updated dependencies [4135c9bf]
  - @solid-primitives/context@0.2.0

## 1.2.1

### Patch Changes

- 865d5ee9: Fix build. (remove keepNames option)
- Updated dependencies [865d5ee9]
  - @solid-primitives/context@0.1.4

## 1.2.0

### Minor Changes

- 205bc4af: Added a chained typesafe provider into the i18n package

## 1.1.4

### Patch Changes

- 5525fd23: Check if `navigator` is defined before using it. (Fixes #307)

## 1.1.3

### Patch Changes

- dd2d7d1c: Improve export conditions.

## 1.1.2

### Patch Changes

- b662fe9f: Improve package export contidions for SSR (node, workers, deno)

## 1.1.1

### Patch Changes

- 7ac41ed: Update to solid-js version 1.5

## Changelog up to version 1.1.0

0.0.100

First commit of the i18n primitive.

1.0.0

General package clean-up and added testing facility.

1.0.1

Releasd with CJS support.

1.0.8

Patch CJS support release.

1.0.9

Updated to Solid 1.3
