---
"@solid-primitives/storage": patch
---

Fix `makePersisted` saving stale data for stores with `solid-js` 2.0.5. Since `@solidjs/signals` 2.0.5, a store write only becomes visible at the flush that carries it, so reading the store right after the setter returned the previous value and persisted that. Store writes are now persisted once their flush has run (several writes in one frame share a single persist). Signal setters still persist synchronously.
