---
"@solid-primitives/raf": patch
---

fix(raf): keep hydration ids and `added()` aligned between server and client (#1181)

`targetFPS` with an accessor `fps` (and so `createMs` with one) created a memo only on the client, which took a hydration id and broke hydration of every element rendered after it. It now uses a plain getter. `useGlobalRAF`'s server stub now tracks `add`/`remove` for each registration, so `added()` renders the same value on the server as the hydrating client reads after an `add()` during render.
