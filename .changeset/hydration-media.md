---
"@solid-primitives/media": patch
---

fix(media): compute `createBreakpoints`' `key` from the fallback state on the server (#1181)

On the server, `matches.key` always returned the last breakpoint name, even though no breakpoint matched in the fallback state, while the hydrating client computed it from that state (`undefined` by default). Solid doesn't patch text that differs while hydrating, so a rendered `key` could keep the server's largest breakpoint for good, e.g. on small screens where nothing matches. The server now computes `key` the same way as the client: the last breakpoint the `fallbackState` matches, or `undefined`. `createBreakpoints` also no longer mutates the `fallbackState` object you pass in.

Breakpoints created before `hydrate()` (e.g. in a module-level root) now also read the fallback state while hydrating, and switch to the live state once hydration ends. Before, they read the live state, which Solid didn't patch into the server's text, and nothing updated it afterwards. The `Matches` type's `key` is now `keyof T | undefined`, since no breakpoint may match.
