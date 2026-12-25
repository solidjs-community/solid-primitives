---
"@solid-primitives/timer": patch
---

`createTimer`: keep the elapsed fraction when the delay changes again before the handler has run. An interval whose delay accessor kept running again within half of the delay never fired, and a timer that was paused twice forgot the time elapsed before the first pause. An interval that is disposed in its handler after a delay change now stops.
