---
"@solid-primitives/sse": patch
---

fix(sse): keep later siblings hydrating and start at server state while hydrating (#1181)

`createSSE` and `createSSEStream`'s client-only computations and effects are now `transparent`, taking no hydration ids. When created during hydration, they start at the server's state (`readyState` `CLOSED`, `data` pending or `initialValue`) and open the connection in `onSettled`, returning the real signals directly.
