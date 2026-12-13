---
"@solid-primitives/intersection-observer": patch
---

fix(intersection-observer): hydrate cleanly in server-rendered apps (#1181)

- `createIntersectionObserver`, `createViewportObserver` (every overload) and `createVisibilityObserver` return early on the server but created effects on the client, so every element rendered after them missed its hydration key and stayed dead after hydration. Their effects are now `transparent`, taking no hydration id.
- `createVisibilityObserver` (without `initialValue`) and `createIntersectionObserver`'s `isVisible`, read while hydrating, now return `false` as the server did until the first observation, instead of throwing `NotReadyError`. Used inside `<Loading>` as documented, they used to swap the server-rendered content for the fallback. Reads first made after the hydration pass settles still throw, as in client-only apps (uses `createHydrationSettled` from `@solid-primitives/utils`).
- `isVisible(el)` for an element the observer hadn't reported yet read nothing reactive, so a reader that got `NotReadyError` (or `false` while hydrating) was never re-run when the element was first reported. It now re-runs.
