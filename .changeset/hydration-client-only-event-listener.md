---
"@solid-primitives/event-listener": patch
---

fix(event-listener): make listener effects client-only and id-free during hydration (#1181)

`createEventListener` used to mint a placeholder owner on the server to balance the effect it creates on the client. It now creates nothing on the server, and its effects are `transparent`, so they take no hydration id on either side. `createEventSignal`, `createEventListenerMap` and both `eventListener` forms follow suit. Primitives that call `createEventListener` only on the client, such as `@solid-primitives/pointer`, no longer shift the hydration ids of the elements rendered after them.
