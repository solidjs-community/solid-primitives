---
"@solid-primitives/mouse": patch
---

fix(mouse): keep later siblings hydrating when `createMousePosition` gets an accessor target (#1181)

`createMousePosition(target)` with a reactive target (`createMousePosition(el)` with a signal, or `() => window`) created an effect on the client that the server never created, so every element rendered after it in the same component failed to hydrate. That effect is now `transparent` and takes no hydration id. `createPositionToElement` uses `onClientSettled` for the same reason on its client-only path.
