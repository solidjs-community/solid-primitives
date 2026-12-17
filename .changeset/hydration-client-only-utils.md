---
"@solid-primitives/utils": patch
---

fix(utils): add internal `onClientSettled`, `createHydrationSettled` and `createHydrationEndTracker` helpers for hydration-safe primitives

These are exported for other `@solid-primitives` packages and aren't part of the public API yet: they may change in any release.

For code paths the server never runs (after an `if (isServer) return` guard). A plain `onSettled` there takes a hydration id on the client that the server never took, shifting the ids of every later sibling. `onClientSettled(fn)` runs `fn` once after the flush settles, like `onSettled`, but through a `transparent` effect. It does nothing on the server. Call it where you could create an effect; inside an `onSettled` or `createTrackedEffect` callback, use `onSettled`.

`createHydrationEndTracker()`: for a read that serves the server's value while `isHydrating()`. Read the live source first, then call the returned function from the branch that serves the server's value: that reader re-runs once hydration ends, even if its source never changes. Outside hydration the returned function does nothing.

`createHydrationSettled()`: created while hydration is in progress, returns an accessor that is `false` until hydration ends (Solid's `onHydrationEnd`, including streamed `<Loading>` boundaries), then `true`; created at any other time it is always `true`. It is page-wide, so interactive readers gated on it wait for the whole page; it's kept only for the cases #1199 has to solve (intersection-observer). It takes no hydration id.

Neither helper's signal write throws when Solid ends hydration while disposing a computation (a pending streamed boundary that is removed).

Neither helper creates anything in the caller's owner: their signals are unowned, so they don't shift the names Solid's deferred hydration gives the plain signals created after them.
