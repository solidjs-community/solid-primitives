---
"@solid-primitives/devices": patch
---

fix(devices): stop crashing server renders and keep later siblings hydrating (#1181)

The published build bundled a browser copy of `@solidjs/web`, so the server ran the client code path and crashed on `navigator.mediaDevices`. `@solidjs/web` is now a peer dependency, as in the other packages, and the server returns an empty list again. The client-only filter memos behind `createMicrophones`, `createSpeakers` and `createCameras` are now `transparent`, so they take no hydration id and later siblings hydrate cleanly.
