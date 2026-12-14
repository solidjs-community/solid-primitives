---
"@solid-primitives/intersection-observer": patch
---

fix(intersection-observer): hydrate cleanly in server-rendered apps (#1181)

- `createIntersectionObserver`, `createViewportObserver` (every overload) and `createVisibilityObserver` return early on the server but created effects on the client, so every element rendered after them missed its hydration key and stayed dead after hydration. Their effects are now `transparent`, taking no hydration id.
- `createVisibilityObserver` and `createIntersectionObserver`'s `isVisible` now return the server's value (`false`) until hydration settles, including streamed `<Loading>` boundaries, instead of throwing `NotReadyError` or returning a live value the server didn't render. Used inside `<Loading>` as documented, they used to swap the server-rendered content for the fallback. This also holds for observers created before hydration (for example in a module-level root), whose readers switch to the live value once hydration ends, even if the observer already reported before `hydrate()` and never reports again. An element (for `isVisible`) or accessor (for `createVisibilityObserver`) read during hydration then keeps returning `false`, to any reader, until the first observation; ones first read after hydration still throw, as in client-only apps (uses `createHydrationSettled` from `@solid-primitives/utils`).
- `isVisible(el)` for an element the observer hadn't reported yet read nothing reactive, so a reader that got `NotReadyError` (or `false` while hydrating) was never re-run when the element was first reported. It now re-runs.
