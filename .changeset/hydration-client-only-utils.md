---
"@solid-primitives/utils": minor
---

feat(utils): add `onClientSettled` and `createHydrationSettled` for hydration-safe primitives

For code paths the server never runs (after an `if (isServer) return` guard). A plain `onSettled` there takes a hydration id on the client that the server never took, shifting the ids of every later sibling. `onClientSettled(fn)` runs `fn` once after the flush settles, like `onSettled`, but through a `transparent` effect. It does nothing on the server. Call it where you could create an effect; inside an `onSettled` or `createTrackedEffect` callback, use `onSettled`.

`createHydrationSettled()` returns an accessor that is `false` on the server and, for a primitive created while hydrating, until the hydration pass that created it settles: the end of `hydrate()` for the shell, or of a streamed `<Loading>` boundary's resume pass for content inside it. It doesn't wait for other boundaries still streaming. Elsewhere it is always `true`. Read it where a primitive chooses between the server-rendered value and the client value; it takes no hydration id.
