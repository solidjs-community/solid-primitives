---
"@solid-primitives/dismissable": patch
---

fix(dismissable): keep `createDismissableLayer` from breaking hydration (#1181)

`createDismissableLayer` creates nothing on the server, but on the client its effect and `isTop` memo took hydration ids, so the layer's content and every element after it in a server-rendered app stayed dead. The effect is now `transparent` and `isTop` is a plain getter, so neither takes an id. While hydrating, `isTop()` reads `false`, as the server rendered it, and switches to the live value once hydration has settled.

The gated accessors stay refresh targets: `refresh()` and `affects()` still reach the memo or derived signal behind them.
