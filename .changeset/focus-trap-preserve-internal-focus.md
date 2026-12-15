---
"@solid-primitives/focus": patch
---

`createFocusTrap` preserves focus already inside the trap, skips pending initial focus after deactivation or disposal, and recovers lost focus after DOM changes without an extra delay.
