---
"@solid-primitives/intersection-observer": patch
---

fix(intersection-observer): hydrate cleanly in server-rendered apps (#1181)

- `createIntersectionObserver`, `createViewportObserver` (every overload) and `createVisibilityObserver` return early on the server but created effects on the client, so every element rendered after them missed its hydration key and stayed dead after hydration. Their effects are now `transparent`, taking no hydration id.
- When created while hydrating, `createVisibilityObserver` (without `initialValue`) and `createIntersectionObserver`'s `isVisible` now start at the server's `false` instead of throwing `NotReadyError` before the first observation, so server-rendered content isn't replaced by a `<Loading>` fallback while waiting for the observer.
- `isVisible(el)` for an element the observer hadn't reported yet now tracks observer reports so readers re-run on first observation.
