---
"@solid-primitives/favicon": patch
---

fix(favicon): make the package importable on the server and hydration-safe (#1181)

`FaviconLink` was shipped as client-compiled JSX, so importing the package on the server threw, and on the client it couldn't claim the server-rendered `<link>`. It now renders through `@solidjs/web`'s `dynamic`, which works on both sides. The client-only effects and memos behind `createFavicon`, `createFaviconScheme`, `createFaviconAnimation`, `createFaviconBadge` and `createFaviconProgress` no longer take hydration ids, so the elements rendered after them hydrate. A reader claiming server-rendered DOM gets what the server rendered (the raw `href`, the `"light"` scheme, and frame `0`/not playing); once its own claim is over it gets the client's value, so readers that are already interactive stay live while other streamed boundaries are pending. A value that never changes after the claim switches once the page's hydration ends, including for primitives created outside hydration (e.g. in a module-level root). `createFavicon`'s reactive href now resolves against the current `<base>` on every read, like the static one.
