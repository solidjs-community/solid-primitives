---
"@solid-primitives/date": patch
---

fix(date): keep hydration ids in sync and refresh `now` after hydration (#1181)

`createDateNow` created its interval effect only on the client, so every element rendered after it, or after `createTimeDifferenceFromNow`, `createTimeAgo` or `createCountdownFromNow`, failed to hydrate. The effect is now `transparent` and takes no hydration id. The client can't know the server's `new Date()`, so once the part of the page that created it has hydrated (without waiting for other `<Loading>` boundaries still streaming in) `now` is updated: text rendered from it no longer keeps the server's time until the next tick, or for good when autoupdating is disabled.
