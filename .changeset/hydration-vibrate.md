---
"@solid-primitives/vibrate": patch
---

fix(vibrate): keep later siblings hydrating and make `supported` hydration-safe (#1181)

On devices with the Vibration API, `createVibrate` and `createPulse` with an accessor created a client-only effect that took a hydration id the server never handed out, so every element rendered after them failed to hydrate. Those effects are now `transparent`. Their `supported` flag also reads `false` to a reader claiming server-rendered DOM, as the server rendered it, and `true` otherwise, so event handlers and effects see `true` even while streamed boundaries are still pending; a JSX reader that rendered `false` switches once the page's hydration ends. Read it as a property (`v.supported`) in JSX to pick up the change.
