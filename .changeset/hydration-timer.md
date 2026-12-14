---
"@solid-primitives/timer": patch
---

fix(timer): keep hydration ids and values in sync with the server (#1181)

`createTimer`, `createTimeoutLoop` and `createPausableTimer` with an accessor delay, and `createPolled` and `createIntervalCounter` with any delay, created reactive nodes only on the client, so every element rendered after them failed to hydrate. Those nodes are now `transparent` and take no hydration id. `createPausableTimer`'s `isActive`, `isPaused` and `remaining` now return what the server rendered (an idle timer with the full delay) until hydration settles, then the client timer's state, instead of leaving the server's "inactive" text on screen.
