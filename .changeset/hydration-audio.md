---
"@solid-primitives/audio": patch
---

fix(audio): keep later siblings hydrating when `createAudio` gets an accessor source (#1181)

`createAudio(() => src)` created a client-only effect to follow the source, which took a hydration id the server never handed out, so every element rendered after it in the same component failed to hydrate. The effect is now `transparent` and takes no id.
