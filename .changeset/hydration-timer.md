---
"@solid-primitives/timer": patch
---

fix(timer): keep hydration ids aligned and start auto-starting timers in `onSettled` (#1181)

`createTimer`, `createTimeoutLoop`, `createPausableTimer`, `createPolled`, and `createIntervalCounter` now mark client-only reactive nodes `transparent` so they take no hydration ids. When created during hydration, `createPausableTimer` starts its signals in the server's idle state and begins auto-start in `onSettled`.
