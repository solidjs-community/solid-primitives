---
"@solid-primitives/workers": patch
---

fix(workers): keep later siblings hydrating and serve `undefined` from `createWorkerQuery` while hydrating (#1181)

`createWorkerQuery` and `createReactiveWorker` created client-only nodes that took hydration ids the server never handed out, so every element rendered after them in the same component failed to hydrate. Those nodes are now `transparent`. `createWorkerQuery` also no longer suspends while hydrating: it reads `undefined`, as the server rendered, until its first result arrives, instead of deferring the root mount or discarding a `<Loading>` boundary's server markup.

The returned accessor stays a refresh target, so `refresh(query)` re-runs the query as before.
