---
"@solid-primitives/idle": patch
---

fix(idle): stop `createIdleTimer` from shifting hydration ids (#1181)

`createIdleTimer` created its signals and `onSettled` only on the client, shifting hydration ids of later siblings. They are now created on both sides so server and client ids stay aligned.
