---
"@solid-primitives/utils": patch
---

fix(utils): add internal `onClientSettled`, `createHydrationSettled` and `createHydrationEndTracker` helpers for hydration-safe primitives

These are exported for other `@solid-primitives` packages and aren't part of the public API yet: they may change in any release.

For code paths the server never runs (after an `if (isServer) return` guard). A plain `onSettled` there takes a hydration id on the client that the server never took, shifting the ids of every later sibling. `onClientSettled(fn)` runs `fn` once after the flush settles, like `onSettled`, but through a `transparent` effect. It does nothing on the server. Call it where you could create an effect; inside an `onSettled` or `createTrackedEffect` callback, use `onSettled`.

`createHydrationSettled()`: created while hydration is in progress, returns an accessor that is `false` until hydration ends (Solid's `onHydrationEnd`, including streamed `<Loading>` boundaries), then `true`; created at any other time it is always `true`. Read it on the client path where a primitive chooses between the server-rendered value and the client value; it takes no hydration id.

`createHydrationEndTracker()`: for primitives that may be created outside hydration (e.g. in a module-level root) but read while hydrating, where `createHydrationSettled()` is always `true`. Calling the returned function from the read that serves the server's value re-runs that reader once hydration ends. Outside hydration the returned function does nothing.

Neither helper creates anything in the caller's owner: their signals are unowned, so they don't shift the names Solid's deferred hydration gives the plain signals created after them.
