---
"@solid-primitives/timer": patch
---

fix(timer): keep hydration ids and values in sync with the server (#1181)

`createTimer`, `createTimeoutLoop` and `createPausableTimer` with an accessor delay, and `createPolled` and `createIntervalCounter` with any delay, created reactive nodes only on the client, so every element rendered after them failed to hydrate. Those nodes are now `transparent` and take no hydration id. `createPausableTimer`'s `isActive`, `isPaused` and `remaining` now return what the server rendered (an idle timer with the full delay) when read while hydrating, and the client timer's state when read after that, instead of leaving the server's "inactive" text on screen. A reader served the server's state re-runs on the timer's next start, pause, resume or reset, or when hydration ends. A reader that runs after hydration doesn't wait for streamed boundaries still pending elsewhere on the page, but a timer that auto-starts is already running when its reader claims the server DOM, so that reader shows the live state only once hydration ends (#1199).
