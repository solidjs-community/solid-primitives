---
"@solid-primitives/raf": patch
---

createMs: reset the counter once it passes `limit`. It only reset when a frame landed exactly on the limit, so with browser frame timestamps it usually kept counting.
