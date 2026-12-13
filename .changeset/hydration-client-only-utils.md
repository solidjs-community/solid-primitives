---
"@solid-primitives/utils": minor
---

feat(utils): add `onClientSettled`, an `onSettled` that takes no hydration id

For code paths the server never runs (after an `if (isServer) return` guard). A plain `onSettled` there takes a hydration id on the client that the server never took, shifting the ids of every later sibling. `onClientSettled(fn)` runs `fn` once after the flush settles, like `onSettled`, but through a `transparent` effect. It does nothing on the server. Call it where you could create an effect; inside an `onSettled` or `createTrackedEffect` callback, use `onSettled`.
