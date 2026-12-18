---
"@solid-primitives/mouse": patch
---

fix(mouse): keep later siblings hydrating when `createMousePosition` gets an accessor target (#1181)

`createMousePosition(target)` with a reactive target created a client-only effect that shifted hydration ids of later siblings. That effect is now `transparent` and takes no hydration id.
