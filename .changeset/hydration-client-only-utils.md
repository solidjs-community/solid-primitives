---
"@solid-primitives/utils": minor
---

feat(utils): add `onClientSettled` and `createHydrationSettled` for hydration-safe primitives

For code paths the server never runs (after an `if (isServer) return` guard). A plain `onSettled` there takes a hydration id on the client that the server never took, shifting the ids of every later sibling. `onClientSettled(fn)` runs `fn` once after the flush settles, like `onSettled`, but through a `transparent` effect. It does nothing on the server. Call it where you could create an effect; inside an `onSettled` or `createTrackedEffect` callback, use `onSettled`.

`createHydrationSettled()`: created while hydration is in progress, returns an accessor that is `false` until hydration ends (Solid's `onHydrationEnd`, including streamed `<Loading>` boundaries), then `true`; created at any other time it is always `true`. Read it on the client path where a primitive chooses between the server-rendered value and the client value; it takes no hydration id.
