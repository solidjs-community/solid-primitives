---
"@solid-primitives/resize-observer": patch
---

`createElementSize` with an accessor target no longer measures the element synchronously during hydration. That measurement ran inside `hydrate()` and forced a style and layout flush partway through hydration (#1175). The size now stays at the SSR fallback (`null`) until the ResizeObserver's first delivery, which runs after layout. Client-only renders and later target changes still measure synchronously.
