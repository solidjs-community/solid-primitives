---
"@solid-primitives/floating": patch
---

`createFloating` no longer positions inside `hydrate()` when both elements are in the server markup, which forced a style and layout flush partway through hydration. It keeps the unpositioned server styles and positions in the animation frame after hydration.
