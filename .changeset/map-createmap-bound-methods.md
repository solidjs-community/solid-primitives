---
"@solid-primitives/map": patch
---

Bind the methods returned by the deprecated `createMap` proxy to the underlying map, so `get`, `set`, `has`, `delete`, `forEach` and iteration no longer throw on the value it returns.

The bound function is cached, so `map.get` is the same function object on every read, and a bound method ignores a later `.call`: `map.get.call(other, k)` reads the bound map, not `other`.
