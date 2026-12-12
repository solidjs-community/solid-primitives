---
"@solid-primitives/a11y": patch
---

`createReducedMotion` starts as `false` during hydration, matching the server, and reads the preference in the animation frame after hydration. It used to read it inside `hydrate()`, and because Solid doesn't write to the DOM during hydration, users with Reduce Motion enabled kept the server-rendered markup until the setting changed.
