---
"@solid-primitives/styles": patch
"@solid-primitives/active-element": patch
"@solid-primitives/connectivity": patch
"@solid-primitives/page-utilities": patch
---

Fix hydration of `createRemSize`, `createActiveElement`, `createConnectivitySignal` and `createPageVisibility`. They return early on the server, but on the client `createHydratableSignal`'s `onSettled` consumed a hydration id, so elements after them were not hydrated. They now read their value in the animation frame after hydration, through `@solid-primitives/utils`' `afterHydration`.
