---
"@solid-primitives/geolocation": patch
---

Fix SSR crashes inside `<Loading>`. Without a seed, `createGeolocation` and `createGeolocationWatcher` threw `new NotReadyError("<message>")` on the server, and Solid called `.then` on that string (`error.source?.then is not a function`) when the value was read through a memo or a streamed `<Loading>`. They now stay pending like a client-only source, so `<Loading>` renders its fallback and the client resolves the position after hydration. A seeded `createGeolocation` returns one settled promise instead of a new one per read, and seeded coordinates serialize as plain data (their `toJSON` is no longer an enumerable function, which seroval rejected in stream mode).
