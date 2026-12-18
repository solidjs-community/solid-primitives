---
"@solid-primitives/spring": patch
---

fix(spring): stop `createDerivedSpring` from shifting hydration ids (#1181)

`createDerivedSpring` created the effect that follows its target only on the client, so every element rendered after it failed to hydrate. The effect is now `transparent` and takes no hydration id.
