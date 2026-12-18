---
"@solid-primitives/lifecycle": patch
---

fix(lifecycle): keep `createIsMounted` and `isHydrated` from shifting hydration ids (#1181)

`createIsMounted` returned early on the server before calling `onSettled`, shifting hydration ids of later siblings in the same component or memo. Both server and client now create the signal and `onSettled` in the same order.
