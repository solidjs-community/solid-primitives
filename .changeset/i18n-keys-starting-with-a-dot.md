---
"@solid-primitives/i18n": patch
---

`translator` now finds keys that start with a dot, like `".NET developer"`, and passes them unchanged to `onMissingKey`.
