---
"@solid-primitives/bounds": patch
---

Fix hydration of `createElementBounds`. The server created none of the client's reactive nodes, so elements after it were not hydrated; it now creates the same ones without touching the DOM. During hydration the element is measured in the animation frame after hydration instead of in `onSettled`, which ran inside `hydrate()` and forced a style and layout flush.
