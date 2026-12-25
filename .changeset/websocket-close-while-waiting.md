---
"@solid-primitives/websocket": patch
---

`makeReconnectingWS`, `createReconnectingWS` and `makeHeartbeatWS`: closing the web socket or disposing its owner no longer opens a new connection when a reconnect or a heartbeat is pending. `reconnect()` during the wait opens one connection. A replaced web socket that closes late no longer stops the heartbeat of the new one or sets `createWSState` to `3`, and `createWSState` is `3` after `close()` during the wait. A `close` that was saved before `makeHeartbeatWS` stops the heartbeat too.
