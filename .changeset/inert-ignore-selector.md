---
"@solid-primitives/interaction": minor
---

Add an `ignoreSelector` option to `makeInertOthers` and `createInertOthers`. Elements matching it stay exposed like `ignore`, under any strategy, and the selector is checked again whenever the document changes while the layer is open. So a region portalled in later, even nested inside new content or inside a branch that is already hidden, stays exposed. A layer's matches also stay exposed to the layers below it.
