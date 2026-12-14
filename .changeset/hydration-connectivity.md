---
"@solid-primitives/connectivity": patch
---

fix(connectivity): read the server's network state while hydrating (#1181)

`createNetworkInformation` and `useNetworkInformation` read the live network state as soon as they ran on the client, but the server renders `online` as `true` and the Network Information fields as `undefined`, and Solid doesn't patch text that differs while hydrating. On Chromium (or when loading offline) the rendered values stayed at the server's for good. They now return the server's values until hydration settles, then the live ones. Client-only apps get the live values at once, as before.
