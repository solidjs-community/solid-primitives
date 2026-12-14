---
"@solid-primitives/geolocation": patch
---

fix(geolocation): keep later siblings hydrating and the server's value until hydration ends (#1181)

`createGeolocationWatcher` created a client-only effect to start and stop the watcher, which took a hydration id the server never handed out, so every element rendered after it failed to hydrate and the rendered location never updated. The effect is now `transparent` and takes no id. GPS fixes and errors that arrive while hydration is still in progress (including streamed `<Loading>` boundaries) are now applied once it has finished, so `location()`, `error()`, `createDistance` and `createWithinRadius` keep reading what the server rendered until then. This also fixes `createDistance` and `createWithinRadius`.
