---
"@solid-primitives/pointer": patch
---

fix(pointer): don't shift hydration ids (#1181)

`createPointerListeners`, `createPerPointerListeners`, `createPointerPosition`, `createPointerList` and the `pointerPosition`/`pointerHover` ref factories return early on the server but created event-listener effects on the client, so every element rendered after them missed its hydration key and stayed dead after hydration. Fixed by requiring the `@solid-primitives/event-listener` release whose effects take no hydration id.
