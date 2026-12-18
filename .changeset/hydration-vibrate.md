---
"@solid-primitives/vibrate": patch
---

fix(vibrate): keep later siblings hydrating (#1181)

On devices with the Vibration API, `createVibrate` and `createPulse` with an accessor created a client-only effect that took a hydration id the server never handed out, so elements rendered after them failed to hydrate. Those effects are now `transparent`.
