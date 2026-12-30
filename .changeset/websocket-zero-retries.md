---
"@solid-primitives/websocket": patch
---

`makeReconnectingWS` and `createReconnectingWS` now honor `retries: 0` and `delay: 0`. Before, `retries: 0` reconnected without a limit and `delay: 0` waited 3000 ms.
