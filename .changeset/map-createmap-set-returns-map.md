---
"@solid-primitives/map": patch
---

`set` on the value returned by the deprecated `createMap` now returns that callable map, as its type says, instead of the underlying `ReactiveMap`.
