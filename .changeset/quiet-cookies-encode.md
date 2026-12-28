---
"@solid-primitives/storage": patch
---

`cookieStorage.setItem` no longer throws `URIError` for emoji and other characters outside the basic
multilingual plane, and a `%` that is not part of a decodable escape sequence (as in `100%` or
`5%fee`) now reads back instead of throwing.
