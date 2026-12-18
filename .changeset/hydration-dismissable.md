---
"@solid-primitives/dismissable": patch
---

fix(dismissable): keep `createDismissableLayer` from breaking hydration (#1181)

`createDismissableLayer` creates nothing on the server, but on the client its effect and `isTop` memo took hydration ids, so elements after it failed to hydrate. Both nodes are now `transparent` and take no hydration id, returning the real memo directly.
