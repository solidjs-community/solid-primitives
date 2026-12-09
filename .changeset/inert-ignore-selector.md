---
"@solid-primitives/interaction": minor
---

Add an `ignoreSelector` option to `makeInertOthers` and `createInertOthers`. Elements matching it stay exposed like `ignore`, under any strategy, and the selector is checked again whenever elements are added or removed while the layer is open. So a region portalled in later, even nested inside new content or inside a branch that is already hidden, stays exposed. Only child-list changes are observed: an existing element that starts matching through an attribute change is picked up at the next sweep. A layer's matches also stay exposed to the layers below it.
