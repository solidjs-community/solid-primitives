---
"@solid-primitives/intersection-observer": patch
---

Fix `createIntersectionObserver` storing empty entries in browsers: `entries[i].isIntersecting`, `entries[i].target` and `isVisible(el)` were all `undefined`. The entry was copied with `{ ...entry }`, which drops every field of an `IntersectionObserverEntry`, so the entry itself is stored now.
