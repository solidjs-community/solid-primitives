---
"@solid-primitives/presence": patch
---

Unmount timer-only zero-duration exits in the same reactive flush instead of deferring with `setTimeout(..., 0)`
