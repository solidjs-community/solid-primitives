# @solid-primitives/keyboard

## 2.1.1

### Patch Changes

- eb70fe9: fix(keyboard): keep keyboard singletons and `createKeyHold` hydration-safe (#1181)

  `createKeyHold`'s client-only memo is now `transparent`, and the shared singleton primitives (`useKeyDownEvent`, `useKeyDownList`, `useCurrentlyHeldKey`, `useKeyDownSequence`) return a per-consumer view (`createSignal` + `onSettled`) so claiming readers always see the server value even when a key was already held before hydration.

- Updated dependencies [eb70fe9]
- Updated dependencies [eb70fe9]
- Updated dependencies [576a214]
  - @solid-primitives/event-listener@3.0.1
  - @solid-primitives/rootless@2.0.1
  - @solid-primitives/utils@7.1.1

## 2.1.0

### Minor Changes

- a176399: Add `createShortcuts` and `makeShortcutRegistry`: register many keyboard shortcuts through a single keydown/keyup listener pair, with dynamic registration, per-shortcut `enabled`/`ignoreInputs`/`requireReset`/`preventDefault`, an optional scope element, and a deterministic conflict policy (most recently registered eligible shortcut wins). `createShortcut` is unchanged.

  Fix pressed-key tracking: keys are now released by the value recorded at keydown per physical key (`event.code`), so releasing Shift before a digit (`!` -> `1`) no longer leaves a stuck key in `useKeyDownList`, `createShortcut` and the registry. A scoped registry now also tracks key releases on `window` and resets when focus leaves the scope, so Tab moving focus out no longer leaves a stuck key. A scope that is not an ancestor of `window` in the event path (a bare `EventTarget`) also listens for keyup on itself, so its releases are seen too.

  Key releases are now always tracked on `window` in the capture phase in `useKeyDownList`, `createShortcut` and the registry, so an app handler calling `stopPropagation()` on keyup no longer leaves keys stuck. `CapsLock`, `NumLock` and `ScrollLock` are ignored (macOS sends only one of keydown/keyup for CapsLock, which broke every shortcut afterwards). `ignoreWithinInputs` / `ignoreInputs` now work for inputs inside iframes and open shadow roots, and a registry scope may be an iframe document.

  Holding both physical keys of a modifier (for example ControlLeft and ControlRight) no longer drops the modifier from the pressed set when only one of them is released while its event flag (`ctrlKey`, `shiftKey`, `altKey`, `metaKey`) is still set. Previously a `requireReset` shortcut could fire again before every key was released, and `useKeyDownList` briefly omitted the held modifier.

  **Behavior change:** `ignoreWithinInputs` (`createShortcut`) and `ignoreInputs` (registry) no longer suppress shortcuts while an `<input>` whose type never accepts typed characters has focus: `checkbox`, `button`, `submit`, `reset` and `image` (case-insensitive). Previously every `<input>` was treated as editable. Text-like inputs, `radio`, `range`, `file`, `color`, `textarea`, `select` and `contenteditable` are still ignored, since they consume typed characters or keys such as arrows.

  Keys whose `event.code` is empty or `"Unidentified"` (virtual/IME and some Android keyboards) no longer share one tracking slot, so pressing and releasing several of them can no longer leave a key stuck in `useKeyDownList`, `createShortcut` or the registry; they are tracked by `event.key` instead. In `+`-joined shortcut strings a literal plus key is now recognised in any position (`"Control+++K"`, `"a+++b"`), not only at the end.

## 2.0.0

### Major Changes

- d2e5c43: Migrate to Solid.js v2.0 (beta.14)

  ## Breaking Changes

  **Peer dependency**: `solid-js@^2.0.0-beta.14` and `@solidjs/web@^2.0.0-beta.14` are now required.

  ### Removed deprecated tuple API from `useKeyDownList`

  The old destructuring form is no longer supported:

  ```ts
  // ❌ removed
  const [keys, { event }] = useKeyDownList();

  // ✅ use the dedicated primitives instead
  const keys = useKeyDownList();
  const event = useKeyDownEvent();
  ```

  ### `isServer` import source

  `isServer` is now sourced from `@solidjs/web` instead of `solid-js/web` (handled internally — no consumer change needed).

  ### `createShortcut` — synchronous `preventDefault`

  `createShortcut` now registers a direct `keydown` event listener instead of using a reactive effect. This fixes `preventDefault` calling correctly within the same event dispatch, which was not guaranteed with Solid 2.0's deferred effect scheduling.

  ### `createKeyHold` — side-effect-free memo

  The `preventDefault` side effect has been moved out of the reactive `createMemo` into a dedicated `keydown` listener, aligning with Solid 2.0's guidance against side effects in memos.

### Minor Changes

- 393a6a6: Add an `anyOrder` option to `createShortcut` (resolves #663). When `true`, the keys can be pressed in any order — e.g. `Shift+Control+M` as well as `Control+Shift+M` — as long as they all end up held down together, matching how most editors (like VS Code) handle shortcuts. Disabled by default, so this is non-breaking; `keys` still has to be pressed in the given order unless the option is set.
- 4359f62: Add an `ignoreWithinInputs` option to `createShortcut` (resolves #475). When `true`, the shortcut is skipped entirely while focus is on an `input`, `textarea`, `select`, or `contenteditable` element, so it doesn't interrupt typing — previously there was no way to define a single-key shortcut (e.g. `["S"]`) without it firing on every keystroke of that letter in a text field. Disabled by default, so this is non-breaking; combos with a modifier (e.g. `Control+S`) don't need it, since the modifier itself already prevents a character from being typed.

### Patch Changes

- bd54dde: Fix `createShortcut` and `useKeyDownList` (and everything built on it: `useCurrentlyHeldKey`, `useKeyDownSequence`) failing to re-trigger — and, for `createShortcut`, failing to `preventDefault` — on repeated presses of shortcuts involving the `Meta` key, e.g. `["Meta", "P"]` on macOS. macOS never fires `keyup` for other keys held down together with Meta, only for Meta itself, so both now treat Meta's `keyup` as a signal to clear all tracked keys, preventing stale key state from corrupting the next press.
- dd165cd: Make client-only effects transparent to Solid 2 hydration and call hydratable helpers’ onSettled on both server and client so later nodes bind correctly.
- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).
- c98cb2d: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.
- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.
- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

- Updated dependencies [89c5324]
- Updated dependencies [cc30d55]
- Updated dependencies [5fc4efa]
- Updated dependencies [a47cf15]
- Updated dependencies [ab4c926]
- Updated dependencies [4a5bf32]
- Updated dependencies [dd165cd]
- Updated dependencies [7ee755d]
- Updated dependencies [50e36c9]
- Updated dependencies [c98cb2d]
- Updated dependencies [1b703e1]
- Updated dependencies [638c530]
- Updated dependencies [04a170e]
- Updated dependencies [91a92aa]
- Updated dependencies [b7ef2f3]
- Updated dependencies [5c23fda]
  - @solid-primitives/utils@7.0.0
  - @solid-primitives/event-listener@3.0.0
  - @solid-primitives/rootless@2.0.0

## 2.0.0-next.8

### Patch Changes

- dd165cd: Make client-only effects transparent to Solid 2 hydration and call hydratable helpers’ onSettled on both server and client so later nodes bind correctly.
- Updated dependencies [dd165cd]
  - @solid-primitives/event-listener@3.0.0-next.8
  - @solid-primitives/utils@7.0.0-next.7

## 2.0.0-next.7

### Patch Changes

- 1b703e1: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.14`.
- Updated dependencies [1b703e1]
  - @solid-primitives/event-listener@3.0.0-next.7
  - @solid-primitives/rootless@2.0.0-next.4
  - @solid-primitives/utils@7.0.0-next.6

## 2.0.0-next.6

### Patch Changes

- 638c530: Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals` peer and dev dependency range to `2.0.0-rc.9`, and `babel-preset-solid` to `2.0.0-rc.2`.

  Two behavior fixes were needed to keep up with upstream changes in this range:

  - `@solid-primitives/deep`: `captureStoreUpdates` no longer missed property changes. As of `2.0.0-rc.1` a store's `[$TRACK]` only fires for structural changes (key additions/removals), so leaf value changes stopped being reported. Each node's direct property values are now tracked individually. Updates are still reported at the shallowest node that actually changed.
  - `@solid-primitives/storage`: `makePersisted` no longer persists stale data. Signal writes stay pending until the next flush in `2.0.0-rc.1`+, so reading the value back inside the setter returned the _previous_ one — persisting stale data, or removing the stored entry entirely when the previous value was nullish. The value returned by the setter is now persisted directly.

- Updated dependencies [7ee755d]
- Updated dependencies [638c530]
  - @solid-primitives/utils@7.0.0-next.5
  - @solid-primitives/event-listener@3.0.0-next.6
  - @solid-primitives/rootless@2.0.0-next.3

## 2.0.0-next.5

### Patch Changes

- Bump the `solid-js`/`@solidjs/web`/`@solidjs/signals`/`babel-preset-solid` peer and dev dependency range to `2.0.0-rc.0`. No API or behavior changes on our end — this tracks upstream's move from the beta series into the release candidate.
- Updated dependencies
  - @solid-primitives/event-listener@3.0.0-next.3
  - @solid-primitives/rootless@2.0.0-next.2
  - @solid-primitives/utils@7.0.0-next.4

## 2.0.0-next.4

### Patch Changes

- 50e36c9: Bump the `solid-js`/`@solidjs/web` peer and dev dependency range to `2.0.0-beta.20`. No API or behavior changes; beta.19/beta.20 introduced no breaking changes upstream (internal tree-shaking work, a new `solid-js/refresh` HMR entry point, and SSR/hydration/`lazy()` bug fixes).
- Updated dependencies [50e36c9]
  - @solid-primitives/event-listener@3.0.0-next.2
  - @solid-primitives/rootless@2.0.0-next.1
  - @solid-primitives/utils@7.0.0-next.2

## 2.0.0-next.3

### Minor Changes

- 393a6a6: Add an `anyOrder` option to `createShortcut` (resolves #663). When `true`, the keys can be pressed in any order — e.g. `Shift+Control+M` as well as `Control+Shift+M` — as long as they all end up held down together, matching how most editors (like VS Code) handle shortcuts. Disabled by default, so this is non-breaking; `keys` still has to be pressed in the given order unless the option is set.

## 2.0.0-next.2

### Minor Changes

- 4359f62: Add an `ignoreWithinInputs` option to `createShortcut` (resolves #475). When `true`, the shortcut is skipped entirely while focus is on an `input`, `textarea`, `select`, or `contenteditable` element, so it doesn't interrupt typing — previously there was no way to define a single-key shortcut (e.g. `["S"]`) without it firing on every keystroke of that letter in a text field. Disabled by default, so this is non-breaking; combos with a modifier (e.g. `Control+S`) don't need it, since the modifier itself already prevents a character from being typed.

## 2.0.0-next.1

### Patch Changes

- bd54dde: Fix `createShortcut` and `useKeyDownList` (and everything built on it: `useCurrentlyHeldKey`, `useKeyDownSequence`) failing to re-trigger — and, for `createShortcut`, failing to `preventDefault` — on repeated presses of shortcuts involving the `Meta` key, e.g. `["Meta", "P"]` on macOS. macOS never fires `keyup` for other keys held down together with Meta, only for Meta itself, so both now treat Meta's `keyup` as a signal to clear all tracked keys, preventing stale key state from corrupting the next press.

## 2.0.0-next.0

### Major Changes

- d2e5c43: Migrate to Solid.js v2.0 (beta.14)

  ## Breaking Changes

  **Peer dependency**: `solid-js@^2.0.0-beta.14` and `@solidjs/web@^2.0.0-beta.14` are now required.

  ### Removed deprecated tuple API from `useKeyDownList`

  The old destructuring form is no longer supported:

  ```ts
  // ❌ removed
  const [keys, { event }] = useKeyDownList();

  // ✅ use the dedicated primitives instead
  const keys = useKeyDownList();
  const event = useKeyDownEvent();
  ```

  ### `isServer` import source

  `isServer` is now sourced from `@solidjs/web` instead of `solid-js/web` (handled internally — no consumer change needed).

  ### `createShortcut` — synchronous `preventDefault`

  `createShortcut` now registers a direct `keydown` event listener instead of using a reactive effect. This fixes `preventDefault` calling correctly within the same event dispatch, which was not guaranteed with Solid 2.0's deferred effect scheduling.

  ### `createKeyHold` — side-effect-free memo

  The `preventDefault` side effect has been moved out of the reactive `createMemo` into a dedicated `keydown` listener, aligning with Solid 2.0's guidance against side effects in memos.

### Patch Changes

- Updated dependencies [89c5324]
- Updated dependencies [4a5bf32]
  - @solid-primitives/utils@7.0.0-next.0
  - @solid-primitives/event-listener@3.0.0-next.0
  - @solid-primitives/rootless@2.0.0-next.0

## 1.3.5

### Patch Changes

- Updated dependencies [6680ab9]
  - @solid-primitives/utils@6.4.0
  - @solid-primitives/event-listener@2.4.5
  - @solid-primitives/rootless@1.5.3

## 1.3.4

### Patch Changes

- Updated dependencies [f32f209]
  - @solid-primitives/event-listener@2.4.4

## 1.3.3

### Patch Changes

- Updated dependencies [48d890d]
  - @solid-primitives/event-listener@2.4.3

## 1.3.2

### Patch Changes

- 396812d: Enable verbatimModuleSyntax -> add `type` keyword to all type imports.
- Updated dependencies [396812d]
  - @solid-primitives/event-listener@2.4.2
  - @solid-primitives/rootless@1.5.2
  - @solid-primitives/utils@6.3.2

## 1.3.1

### Patch Changes

- 53f08cc: fix: Move `"@solid-primitives/source"` export condition under import in package.json
  (Fixes #774, Fixes #749)
- Updated dependencies [53f08cc]
  - @solid-primitives/event-listener@2.4.1
  - @solid-primitives/rootless@1.5.1
  - @solid-primitives/utils@6.3.1

## 1.3.0

### Minor Changes

- ea09f71: Remove CJS support. The package is ESM only now.

### Patch Changes

- Updated dependencies [ea09f71]
  - @solid-primitives/event-listener@2.4.0
  - @solid-primitives/rootless@1.5.0
  - @solid-primitives/utils@6.3.0

## 1.2.8

### Patch Changes

- 74db287: Correct the "homepage" field in package.json
- Updated dependencies [74db287]
  - @solid-primitives/event-listener@2.3.3
  - @solid-primitives/rootless@1.4.5

## 1.2.7

### Patch Changes

- Updated dependencies [48d44c0]
  - @solid-primitives/utils@6.2.3
  - @solid-primitives/event-listener@2.3.2
  - @solid-primitives/rootless@1.4.4

## 1.2.6

### Patch Changes

- d23dd74: Add type exports for cjs
- Updated dependencies [d23dd74]
  - @solid-primitives/event-listener@2.3.1
  - @solid-primitives/rootless@1.4.3
  - @solid-primitives/utils@6.2.2

## 1.2.5

### Patch Changes

- Updated dependencies [b4398ee0]
  - @solid-primitives/event-listener@2.3.0

## 1.2.4

### Patch Changes

- Updated dependencies [92c1e5c4]
  - @solid-primitives/utils@6.2.1
  - @solid-primitives/event-listener@2.2.14
  - @solid-primitives/rootless@1.4.2

## 1.2.3

### Patch Changes

- Updated dependencies [3c007b92]
  - @solid-primitives/utils@6.2.0
  - @solid-primitives/event-listener@2.2.13
  - @solid-primitives/rootless@1.4.1

## 1.2.2

### Patch Changes

- Updated dependencies [f03c47b0]
  - @solid-primitives/event-listener@2.2.12

## 1.2.1

### Patch Changes

- Updated dependencies [2e0bcedf]
- Updated dependencies [5ea65ea9]
  - @solid-primitives/utils@6.1.1
  - @solid-primitives/rootless@1.4.0
  - @solid-primitives/event-listener@2.2.11

## 1.2.0

### Minor Changes

- 5238779f: Add `useKeyDownEvent` primitive

  `useKeyDownList` is now returning just the pressed keys signal (the tuple still works, but it's deprecated and will be removed)

  Modifier keys that were pressed before the listener was attached are now added to the list of pressed keys with the first keydown event

  `createKeyHold` prevents the default behavior of all keydown events if activated

  `createShortcut` callback will not receive the event on reset

## 1.1.0

### Minor Changes

- aa269605: pass the keyboard event to the callback in createShortcut

## 1.0.12

### Patch Changes

- Updated dependencies [2f6d3732]
  - @solid-primitives/utils@6.0.0
  - @solid-primitives/event-listener@2.2.10
  - @solid-primitives/rootless@1.3.2

## 1.0.11

### Patch Changes

- 3fad3789: Revert from publishing separate server, development, and production builds that has to rely on export conditions
  to publishing a single build that can be used in any environment.
  Envs will be checked at with `isDev`and `isServer` consts exported by `"solid-js/web"` so it's still tree-shakeable.
- Updated dependencies [3fad3789]
  - @solid-primitives/event-listener@2.2.9
  - @solid-primitives/rootless@1.3.1
  - @solid-primitives/utils@5.5.1

## 1.0.10

### Patch Changes

- 2b001076: Fix exports (missing server entry)

## 1.0.9

### Patch Changes

- Updated dependencies [d6559a32]
  - @solid-primitives/utils@5.4.0
  - @solid-primitives/event-listener@2.2.8
  - @solid-primitives/rootless@1.2.6

## 1.0.9-beta.0

### Patch Changes

- Updated dependencies [d6559a32]
  - @solid-primitives/utils@5.4.0-beta.0
  - @solid-primitives/event-listener@2.2.8-beta.0
  - @solid-primitives/rootless@1.2.6-beta.0

## 1.0.8

### Patch Changes

- 865d5ee9: Fix build. (remove keepNames option)
- Updated dependencies [865d5ee9]
  - @solid-primitives/event-listener@2.2.7
  - @solid-primitives/rootless@1.2.5
  - @solid-primitives/utils@5.2.1

## 1.0.7

### Patch Changes

- Updated dependencies [c2866ea6]
- Updated dependencies [c2866ea6]
  - @solid-primitives/event-listener@2.2.6
  - @solid-primitives/rootless@1.2.3
  - @solid-primitives/utils@5.0.0

## 1.0.6

### Patch Changes

- dd2d7d1c: Improve export conditions.
- Updated dependencies [dd2d7d1c]
  - @solid-primitives/event-listener@2.2.5
  - @solid-primitives/rootless@1.2.2
  - @solid-primitives/utils@4.0.1

## 1.0.5

### Patch Changes

- 85edc294: Check if the key in keydown and keyup events is a stirng. (fixes #246)

## 1.0.4

### Patch Changes

- Updated dependencies [9ed32b38]
  - @solid-primitives/utils@4.0.0
  - @solid-primitives/event-listener@2.2.4
  - @solid-primitives/rootless@1.2.1

## 1.0.3

### Patch Changes

- b662fe9f: Improve package export contidions for SSR (node, workers, deno)
- Updated dependencies [e36ed229]
- Updated dependencies [a372d0e7]
- Updated dependencies [b662fe9f]
- Updated dependencies [abb8063c]
- Updated dependencies [abb8063c]
  - @solid-primitives/rootless@1.2.0
  - @solid-primitives/utils@3.1.0
  - @solid-primitives/event-listener@2.2.3

## 1.0.2

### Patch Changes

- 7ac41ed: Update to solid-js version 1.5
- Updated dependencies [7ac41ed]
  - @solid-primitives/event-listener@2.2.2
  - @solid-primitives/rootless@1.1.3
  - @solid-primitives/utils@3.0.2

## 1.0.1

### Patch Changes

- Updated dependencies [73b6a34]
  - @solid-primitives/utils@3.0.0
  - @solid-primitives/event-listener@2.2.1
  - @solid-primitives/rootless@1.1.2

## Changelog up to version 1.0.0

0.0.100

Initial release as a Stage-0 primitive.

1.0.0

[PR#159](https://github.com/solidjs-community/solid-primitives/pull/159)

General package refactor. The single initial `makeKeyHoldListener` primitive has been replaced by:

- `useKeyDownList`,
- `useCurrentlyHeldKey`,
- `useKeyDownSequence`,
- `createKeyHold`,
- `createShortcut`
