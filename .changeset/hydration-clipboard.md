---
"@solid-primitives/clipboard": patch
---

fix(clipboard): make createClipboard's client-only nodes id-free during hydration (#1181)

`createClipboard` creates no reactive nodes on the server, but on the client it created a memo (and, with a `data` accessor, an effect) that each took a hydration id, so every element rendered after it failed to hydrate. Both are now `transparent`. The items accessor still reads `[]` while hydrating, as on the server.
