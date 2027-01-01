---
"@solid-primitives/resize-observer": patch
---

`createResizeObserver` reports an element again when it is observed again. Going back to an element that had the same size as the last time (tabs A → B → A) did not call `onResize`, so the caller kept the size of B.
