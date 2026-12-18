---
"@solid-primitives/mediastream": patch
---

fix(mediastream): keep later siblings hydrating after stream and amplitude primitives (#1181)

`createStream`, `createScreen`, `createAmplitudeFromStream` and `createAmplitudeStream` created client-only memos and effects that took hydration ids the server never handed out, so every element rendered after them in the same component failed to hydrate. Those nodes are now `transparent` and take no id.
