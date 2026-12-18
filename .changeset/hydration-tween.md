---
"@solid-primitives/tween": patch
---

fix(tween): stop `createTween` from shifting hydration ids (#1181)

`createTween` created its animation effect only on the client, so every element rendered after it failed to hydrate. The effect is now `transparent` and takes no hydration id.
