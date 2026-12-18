---
"@solid-primitives/workers": patch
---

fix(workers): keep later siblings hydrating and serve `undefined` from `createWorkerQuery` while hydrating (#1181)

`createWorkerQuery` and `createReactiveWorker` created client-only nodes that took hydration ids the server never handed out, so every element rendered after them in the same component failed to hydrate. Those nodes are now `transparent`. `createWorkerQuery` also no longer suspends while hydrating: it reads `undefined`, as the server rendered, until its first result arrives, instead of deferring the root mount or discarding a `<Loading>` boundary's server markup.

`createWorkerQuery` is now a memo created on both sides with Solid's `ssrSource: "client"`; created while hydrating it declares `undefined` as its loading value. It returns that memo, typed `SourceAccessor`, so `refresh()` and `affects()` work on it. Whether the first load suspends is decided when the query is created, not by whichever reader reads it first.
