---
"@solid-primitives/devices": patch
---

fix(devices): stop crashing server renders and keep later siblings hydrating (#1181)

The published build bundled a browser copy of `@solidjs/web`, so the server ran the client code path and crashed on `navigator.mediaDevices`. `@solidjs/web` is now a peer dependency, as in the other packages, and the server returns an empty list again. The client-only memos behind `createMicrophones`, `createSpeakers` and `createCameras` are now `transparent`, so they take no hydration id and the elements rendered after them hydrate. A reader claiming server-rendered DOM gets the server's empty list, then the enumerated devices once its own claim is over, so a streamed boundary never claims with a list the server didn't render, and readers that are already interactive see the live list while other boundaries are still streaming. A list enumerated before hydration (e.g. in a module-level root) that never changes again reaches a reader that claimed with the empty list once the page's hydration ends.

The gated accessors stay refresh targets: `refresh()` and `affects()` still reach the memo or derived signal behind them.
