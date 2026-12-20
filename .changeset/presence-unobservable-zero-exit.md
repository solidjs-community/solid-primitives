---
"@solid-primitives/presence": patch
---

Fix `createPresence` with `animations: true` and a nonpositive exit duration so exits unmount in the same flush when animations cannot be observed (missing `getAnimations`, missing element, or detached element) instead of falling back to a `setTimeout(..., 0)` timer.
