---
"@solid-primitives/clipboard": patch
---

`copyToClipboard` with `value: ""` now copies the empty string. It used to copy the `innerHTML` of the element.
