---
"@solid-primitives/sse": patch
---

Fix `createSSE` never reconnecting when `reconnect` is an object without `retries`, which defaults to `Infinity`.
