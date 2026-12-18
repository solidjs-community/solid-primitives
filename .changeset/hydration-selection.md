---
"@solid-primitives/selection": patch
---

fix(selection): keep hydration ids aligned and sync initial selection in `onSettled` (#1181)

`createSelection`'s client-only effect is now `transparent`, and when created during hydration it starts at `[null, NaN, NaN]` (matching the server) and reads the initial document selection in `onSettled`.
