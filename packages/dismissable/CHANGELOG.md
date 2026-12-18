# @solid-primitives/dismissable

## 0.1.1

### Patch Changes

- eb70fe9: fix(dismissable): keep `createDismissableLayer` from breaking hydration (#1181)

  `createDismissableLayer` creates nothing on the server, but on the client its effect and `isTop` memo took hydration ids, so elements after it failed to hydrate. Both nodes are now `transparent` and take no hydration id, returning the real memo directly.

- Updated dependencies [eb70fe9]
- Updated dependencies [eb70fe9]
- Updated dependencies [576a214]
  - @solid-primitives/event-listener@3.0.1
  - @solid-primitives/interaction@1.2.3
  - @solid-primitives/utils@7.1.1

## 0.1.0

### Minor Changes

- 0e88ead: New package: `@solid-primitives/dismissable`

  Dismissable layers with a shared layer stack. `makeDismissableLayer` / `createDismissableLayer` handle Escape, outside pointer presses and outside focus (reusing `makeInteractOutside` from `@solid-primitives/interaction`), report a reason (`escape`, `outside-pointer`, `outside-focus`, `programmatic`), and only let the topmost non-persistent layer react so nested layers close one at a time. Supports `dismissible` + `onDismissAttempt`, `exclude`, `persistent` layers, `parent` registration for portaled children and `disableOutsidePointerEvents`. `getLayerStack`, `useLayerStack`, `getTopLayer` and `isTopLayer` expose the stack.

  An outside press and the focus move it causes are one interaction (no double `onDismiss` / `onDismissAttempt` for a layer that stays registered), and a touch tap dismisses the layer that was on top when the press began even if the tapped trigger opened a new layer.

### Patch Changes

- Updated dependencies [ae9fb08]
  - @solid-primitives/interaction@1.1.0
