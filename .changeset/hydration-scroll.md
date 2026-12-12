---
"@solid-primitives/scroll": patch
---

Fix hydration of `createScrollPosition` (and `useWindowScrollPosition`). Its client-only `onSettled` consumed a hydration id the server didn't, so elements after it were not hydrated, and it read the scroll position inside `hydrate()`. It now reads in the animation frame after hydration.
