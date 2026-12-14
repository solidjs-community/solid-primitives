---
"@solid-primitives/idle": patch
---

fix(idle): stop `createIdleTimer` from shifting hydration ids (#1181)

`createIdleTimer` started its timer from an `onSettled` created only on the client, so every element rendered after it failed to hydrate, and an idle indicator rendered after it never updated. It now uses `onClientSettled`, which takes no hydration id.
