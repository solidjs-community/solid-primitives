---
"@solid-primitives/sse": patch
---

Fix `createSSE` never reconnecting when `reconnect` is an object without `retries`, which defaults to `Infinity`.

The failed source is now also cleaned up before reconnecting, so sources from `makeSSEWorker` no longer leak a connection and a listener on every retry.

Disposing the owner or calling `close()` or `reconnect()` inside of `onError` no longer schedules another reconnect.
