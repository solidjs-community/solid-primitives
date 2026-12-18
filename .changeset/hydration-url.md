---
"@solid-primitives/url": patch
---

fix(url): start without `#hash` while hydrating and sync in `onSettled` (#1181)

The server never sees a URL's `#hash`, so `createLocationState` now starts with `hash: ""` and a hash-less `href` when created during hydration and syncs the full `window.location` in `onSettled`, returning the real store directly.
