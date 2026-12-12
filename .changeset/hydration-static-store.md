---
"@solid-primitives/static-store": patch
---

`createHydratableStaticStore` reads `update` in the animation frame after hydration instead of in `onSettled`, which runs inside `hydrate()` and forced a style and layout flush partway through hydration.
