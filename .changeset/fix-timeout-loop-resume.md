---
"@solid-primitives/timer": patch
---

`createTimeoutLoop` now finishes the active interval before applying a new delay, including the first interval after resuming. Setting the delay to `false` lets the pending tick run before the loop pauses.
