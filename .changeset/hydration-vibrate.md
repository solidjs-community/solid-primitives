---
"@solid-primitives/vibrate": patch
---

fix(vibrate): keep later siblings hydrating and make `supported` hydration-safe (#1181)

On devices with the Vibration API, `createVibrate` and `createPulse` with an accessor created a client-only effect that took a hydration id the server never handed out, so every element rendered after them failed to hydrate. Those effects are now `transparent`. Their `supported` flag also reads `false` while hydrating, as the server rendered it, then `true` once hydration settles; read it as a property (`v.supported`) in JSX to pick up the change.
