---
"@solid-primitives/mouse": patch
---

Fix hydration of `createPositionToElement`. Its client-only `onSettled` and derived store consumed hydration ids the server didn't, so elements after it were not hydrated. The server now creates the same derived store, and during hydration the element is measured in the animation frame after hydration instead of inside `hydrate()`.
