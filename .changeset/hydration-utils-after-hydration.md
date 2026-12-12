---
"@solid-primitives/utils": minor
---

Add `afterHydration(fn)`, which runs `fn` once in the next animation frame (a macrotask in a hidden document), and use it in `createHydratableSignal`.

`createHydratableSignal` used `onSettled` to replace the server value, but during hydration `onSettled` runs synchronously inside `hydrate()`, so a DOM read in `update` (sizes, `matchMedia`, `getComputedStyle`) forced a style and layout flush partway through hydration. `update` now runs in the next frame, which comes after that hydration pass and before the next paint. It doesn't wait for other streamed `<Loading>` boundaries, and it doesn't overwrite a value written through the returned setter before then. `afterHydration` creates no owner, so it doesn't consume a hydration id.
