---
"@solid-primitives/url": patch
---

fix(url): read the location without its #hash while hydrating (#1181)

The server never sees a URL's `#hash`, so it renders `createLocationState`'s `hash` as `""` and `href` without it, but the hydrating client read the live location, and Solid doesn't patch text that differs while hydrating. Anything rendered from `hash` or `href` (an active tab, a highlighted anchor) kept the server's version until the location next changed. In `createLocationState` and `useSharedLocationState`, a read of `hash` or `href` made while hydrating now returns the hash-less value, and the reader re-runs with the live location as soon as it changes or once hydration ends, so already-interactive parts of the page don't wait for streamed boundaries still loading. Client-only apps get the live location at once, as before.
