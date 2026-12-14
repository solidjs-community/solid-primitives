---
"@solid-primitives/permission": patch
---

fix(permission): keep later siblings hydrating and the server's value until hydration ends (#1181)

`createPermission` created a client-only effect to follow the `PermissionStatus`, which took a hydration id the server never handed out, so every element rendered after it in the same component failed to hydrate and its value never updated on screen. The effect is now `transparent` and takes no id. `permission()` also keeps reading the server's `"unknown"` until hydration has finished (including streamed `<Loading>` boundaries), even if the query resolved earlier, so a boundary still hydrating doesn't mismatch the server's markup. This also fixes `createNotificationPermission` from `@solid-primitives/notification`.
