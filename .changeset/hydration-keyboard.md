---
"@solid-primitives/keyboard": patch
---

fix(keyboard): keep `createKeyHold` from breaking hydration (#1181)

`createKeyHold` returned a memo on the client only, which took a hydration id the server never took, so every element rendered after it in a server-rendered app stayed dead. The memo is now `transparent`, so it takes no id. It still reads the live key state, as before.
