---
"@solid-primitives/input-mask": patch
---

`createInputMask` keeps the caret at position 0 instead of moving it to the end of the input when the cursor is at the start.
