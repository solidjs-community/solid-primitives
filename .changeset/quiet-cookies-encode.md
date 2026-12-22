---
"@solid-primitives/storage": patch
---

`cookieStorage.setItem` no longer throws `URIError` for emoji and other characters outside the basic
multilingual plane, and values containing `%` now read back unchanged.
