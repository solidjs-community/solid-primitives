---
"@solid-primitives/keyboard": patch
---

fix(keyboard): keep `createKeyHold` from breaking hydration (#1181)

`createKeyHold` returned a memo on the client only, which took a hydration id the server never took, so every element rendered after it in a server-rendered app stayed dead. It now returns a plain getter, which takes no id. While hydrating it reads `false`, as the server rendered it, and switches to the live state once hydration has settled.

The gated accessors stay refresh targets: `refresh()` and `affects()` still reach the memo or derived signal behind them.
