---
"@solid-primitives/mutation-observer": patch
---

fix(mutation-observer): make the settle hook client-only and id-free during hydration (#1181)

`createMutationObserver` used to create a placeholder owner on the server to balance the `onSettled` it creates on the client. It now creates nothing on the server, and starts observing through a transparent settle hook that takes no hydration id. That keeps it hydration-safe when it is called only on the client, for example from another primitive's client-only path. The README now notes that `isSupported` is `false` on the server, so rendering shouldn't branch on it.
