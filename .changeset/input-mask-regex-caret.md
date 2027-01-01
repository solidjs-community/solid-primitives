---
"@solid-primitives/input-mask": patch
---

Fix the caret position with regex masks: replaced text in front of the caret did not move it, but text behind it did. With `[/\d{4}(?=\d)/g, s => s + " "]`, typing `123456789` gave `1234 6789 5` instead of `1234 5678 9`.
