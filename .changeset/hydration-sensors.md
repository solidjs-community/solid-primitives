---
"@solid-primitives/sensors": patch
---

fix(sensors): match server stubs to the client's initial values and stop bundling @solidjs/web (#1181)

`createAccelerometer` and `createBattery` now return `undefined` on the server, the value they start with in the browser, instead of a made-up zero/full-battery reading that the hydrating client didn't match: a reading rendered during SSR kept showing the server's fake values while the accessor read `undefined`. `@solidjs/web` is now a peer dependency, so the published build imports `isServer` instead of inlining a client copy that dropped every server guard (`createAccelerometer` and `createGyroscope` threw `addEventListener is not defined` during SSR).
