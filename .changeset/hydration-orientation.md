---
"@solid-primitives/orientation": patch
---

fix(orientation): start at server defaults while hydrating and sync in `onSettled` (#1181)

`createOrientation` now initializes its `angle` and `type` signals to the server defaults when created during hydration and updates them to the live orientation in `onSettled`, so server-rendered text doesn't stay stuck on the server defaults after hydration.
