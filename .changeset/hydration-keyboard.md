---
"@solid-primitives/keyboard": patch
---

fix(keyboard): keep keyboard singletons and `createKeyHold` hydration-safe (#1181)

`createKeyHold`'s client-only memo is now `transparent`, and the shared singleton primitives (`useKeyDownEvent`, `useKeyDownList`, `useCurrentlyHeldKey`, `useKeyDownSequence`) return a per-consumer view (`createSignal` + `onSettled`) so claiming readers always see the server value even when a key was already held before hydration.
