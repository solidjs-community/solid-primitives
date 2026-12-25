---
"@solid-primitives/virtual": minor
---

`createVirtualList` & `VirtualList`: keep the visible rows in sync when the scroll container is moved or detached/re-attached in the DOM (where browsers reset `scrollTop` to `0` without firing a `scroll` event), clamp the effective scroll offset to the list bounds when items shrink so no blank frame is rendered, and add `helpers.syncScroll(scroller?)` to re-read `scrollTop` on demand. Fixes #1229.
