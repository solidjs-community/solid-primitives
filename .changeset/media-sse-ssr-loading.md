---
"@solid-primitives/audio": patch
"@solid-primitives/video": patch
"@solid-primitives/sse": patch
---

Fix SSR crashes when a client-only value is read inside `<Loading>`: `createAudio`'s and `createVideo`/`createVideoPlayer`'s `duration()`, and `createSSE`'s `data()` (without `initialValue`) / `createSSEStream()`, threw `new NotReadyError("<message>")` on the server, which Solid's server renderer treats as a thenable source (`error.source?.then is not a function`). They now stay pending like a client-only source, so `<Loading>` renders its fallback and the client renders the value after hydration.
