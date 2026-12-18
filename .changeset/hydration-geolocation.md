---
"@solid-primitives/geolocation": patch
---

fix(geolocation): keep later siblings hydrating (#1181)

`createGeolocationWatcher` created a client-only effect to start and stop the watcher, which took a hydration id the server never handed out, so elements rendered after it failed to hydrate. The effect is now `transparent` and takes no id. This also fixes `createDistance` and `createWithinRadius`.
