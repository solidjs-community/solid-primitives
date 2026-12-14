---
"@solid-primitives/lifecycle": patch
---

fix(lifecycle): keep `createIsMounted` and `isHydrated` from shifting hydration ids (#1181)

`createIsMounted` registered an `onSettled` on the client that the server stub never created, so every element rendered after it in the same component, or after `isHydrated()` in the same memo, missed its server-rendered twin and stayed dead after hydration. While hydrating it now uses `onClientSettled` from `@solid-primitives/utils`, which takes no hydration id. Outside hydration it keeps using `onSettled`, so it still works inside `createTrackedEffect` and `onSettled` callbacks. Both still read `false` while hydrating and switch to `true` afterwards.
