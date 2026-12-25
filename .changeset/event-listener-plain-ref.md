---
"@solid-primitives/event-listener": patch
---

createEventListener: attach to a plain `let` ref passed as an accessor (`createEventListener(() => ref, …)`). The accessor was only read during setup, before the ref was assigned, so the listener was never added. `createEventListenerMap` and `createEventSignal` had the same problem.
