---
"@solid-primitives/fullscreen": patch
---

fix(fullscreen): keep later siblings hydrating when `createFullscreen` gets an accessor (#1181)

`createFullscreen(() => ref)` created a client-only effect to follow the element, which took a hydration id the server never handed out, so every element rendered after it in the same component (including the enter/exit buttons) failed to hydrate. The effect is now `transparent` and takes no id.
