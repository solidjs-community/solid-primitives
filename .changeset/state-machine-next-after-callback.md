---
"@solid-primitives/state-machine": patch
---

createMachine: make the `next` function passed to state callbacks work after the callback has returned. Calling it from a timeout, a promise or an event handler did nothing since the Solid 2.0 migration.
