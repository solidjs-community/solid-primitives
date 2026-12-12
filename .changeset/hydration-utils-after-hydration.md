---
"@solid-primitives/utils": minor
---

Add `afterHydration(fn)`, which runs `fn` once in the animation frame after hydration has finished, and use it in `createHydratableSignal`.

`createHydratableSignal` used `onSettled` to replace the server value, but during hydration `onSettled` runs synchronously inside `hydrate()`. A DOM read in `update` (sizes, `matchMedia`, `getComputedStyle`) forced a style and layout flush partway through hydration. `update` now runs in the next animation frame, which is after the hydration task and before the next paint. This also changes `createHydratableSignal` users in other packages (media, styles, active-element, connectivity, page-utilities): during hydration they hold the server value until that frame. `afterHydration` doesn't create an owner, so it doesn't consume a hydration id.
