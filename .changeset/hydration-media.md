---
"@solid-primitives/media": patch
---

fix(media): compute `createBreakpoints`' `key` from the fallback state on the server (#1181)

On the server, `matches.key` always returned the last breakpoint name even when no breakpoint matched in the fallback state. The server now computes `key` the same way as the client (the last matching breakpoint in `fallbackState`, or `undefined`), and `createBreakpoints` no longer mutates the `fallbackState` object passed in. The `Matches` type's `key` is now `keyof T | undefined`.
