---
"@solid-primitives/scroll": patch
---

`createPreventScroll`: `allowPinchZoom` now also lets a trackpad pinch and Ctrl+wheel zoom the page. Browsers send both as `wheel` events with `ctrlKey` set, which were always blocked.
