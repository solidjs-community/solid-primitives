---
"@solid-primitives/page-utilities": patch
---

fix(page-utilities): keep later siblings hydrating when `createPageLeaveBlocker` gets an accessor (#1181)

`createPageLeaveBlocker(isDirty)` created an effect on the client that the server never created, so every element rendered after it in the same component failed to hydrate. That effect is now `transparent` and takes no hydration id.
