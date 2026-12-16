---
"@solid-primitives/focus": patch
---

`createFocusTrap` leaves disabled and hidden elements out of its first and last element, so Tab no longer leaves the trap when the last (or first) element is, for example, a disabled button.
