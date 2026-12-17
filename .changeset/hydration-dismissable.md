---
"@solid-primitives/dismissable": patch
---

fix(dismissable): keep `createDismissableLayer` from breaking hydration (#1181)

`createDismissableLayer` creates nothing on the server, but on the client its effect and `isTop` memo took hydration ids, so the layer's content and every element after it in a server-rendered app stayed dead. The effect is now `transparent` and `isTop` is a plain getter, so neither takes an id. Reads made while hydrating return `false`, as the server rendered it. Reads made after that return the live value, so a reader in a part of the page that has already hydrated sees the layer on top without waiting for streamed boundaries still pending elsewhere, and a reader served `false` re-runs on the next stack change or when hydration ends.

The gated accessors stay refresh targets: `refresh()` and `affects()` still reach the memo or derived signal behind them.
