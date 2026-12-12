---
"@solid-primitives/static-store": patch
---

`createHydratableStaticStore` runs `update` in the next animation frame instead of in `onSettled`, which runs inside `hydrate()` and forced a style and layout flush partway through hydration. Keys written through the returned setter before that frame keep their written values; the other keys still get `update`'s values.
