---
"@solid-primitives/notification": patch
---

fix(notification): make `createNotification`'s `supported` hydration-safe (#1181)

The server always renders `supported` as `false`, but a browser with the Notifications API read `true` while hydrating, so UI gated on it (such as `<Show when={supported}>`) failed to hydrate. `supported` now reads `false` while hydrating, then `true` once the part of the page that created it has hydrated, without waiting for other `<Loading>` boundaries still streaming in; read it as a property (`n.supported`) in JSX to pick up the change. It is also `false` when read while hydrating from a notification created earlier (e.g. in a module-level root); there it switches once hydration ends. In a client-only app it is `true` from the start, as before. The README's full example no longer reads `isNotificationSupported()` while rendering.
