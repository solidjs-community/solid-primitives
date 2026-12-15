---
"@solid-primitives/sse": patch
---

fix(sse): keep later siblings hydrating and serve the server's values while hydrating (#1181)

`createSSE` and `createSSEStream` created client-only computations that took hydration ids the server never handed out, so every element rendered after them in the same component failed to hydrate. Those nodes are now `transparent`. While hydrating, `createSSE`'s `readyState()` now reads `CLOSED` and `data()` reads `initialValue` (or stays pending), as on the server, and `createSSEStream` stays pending; once hydration settles they read the live values, so a server-rendered "closed" label no longer sticks.

The gated accessors stay refresh targets: `refresh()` and `affects()` still reach the memo or derived signal behind them.
