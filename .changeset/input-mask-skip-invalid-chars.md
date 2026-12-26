---
"@solid-primitives/input-mask": patch
---

Fix array and string masks when two or more invalid characters sit before a valid one: the position was moved back, so `"999-999-9999"` turned a pasted `"(555) 123-4567"` into `"555-12-3456"` instead of `"555-123-4567"`.
