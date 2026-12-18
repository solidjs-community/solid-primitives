---
"@solid-primitives/permission": patch
---

fix(permission): keep later siblings hydrating (#1181)

`createPermission` created a client-only effect to follow the `PermissionStatus`, which took a hydration id the server never handed out, so elements rendered after it failed to hydrate. The effect is now `transparent` and takes no id. This also fixes `createNotificationPermission` from `@solid-primitives/notification`.
