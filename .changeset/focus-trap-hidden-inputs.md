---
"@solid-primitives/focus": patch
---

`createFocusTrap` leaves `<input type="hidden">` out of its first and last element, so a trap that starts or ends with a hidden input gets the initial focus and Tab stays inside.
