---
"@solid-primitives/websocket": patch
---

`makeReconnectingWS`, `createReconnectingWS` and `makeHeartbeatWS`: closing the web socket or disposing its owner no longer opens a new connection when a reconnect or a heartbeat is pending.
