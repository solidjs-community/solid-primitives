---
"@solid-primitives/storage": patch
---

`makeObjectStorage` now returns `""` for a stored empty string. Missing and inherited keys still return `null`.
