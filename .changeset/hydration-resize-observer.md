---
"@solid-primitives/resize-observer": patch
---

`createWindowSize` and `createVisualViewport` read the window in the animation frame after hydration instead of in `onSettled`, which runs inside `hydrate()`. This also fixes a hydration mismatch in `createVisualViewport`: its client-only `onSettled` consumed a hydration id the server didn't, so elements after it were not hydrated.
