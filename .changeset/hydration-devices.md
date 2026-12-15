---
"@solid-primitives/devices": patch
---

fix(devices): stop crashing server renders and keep later siblings hydrating (#1181)

The published build bundled a browser copy of `@solidjs/web`, so the server ran the client code path and crashed on `navigator.mediaDevices`. `@solidjs/web` is now a peer dependency, as in the other packages, and the server returns an empty list again. The client-only memos behind `createMicrophones`, `createSpeakers` and `createCameras` are now `transparent`, so they take no hydration id and the elements rendered after them hydrate. While hydrating, all four lists keep returning the server's empty list, then switch to the enumerated devices once hydration settles, so a streamed boundary still hydrating never sees a list the server didn't render.

The gated accessors stay refresh targets: `refresh()` and `affects()` still reach the memo or derived signal behind them.
