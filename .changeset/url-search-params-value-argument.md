---
"@solid-primitives/url": patch
---

Fix `ReactiveSearchParams` ignoring the `value` argument of `delete(name, value)` and `has(name, value)`. `delete("tag", "a")` used to remove every `tag`.
