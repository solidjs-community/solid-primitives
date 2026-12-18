---
"@solid-primitives/favicon": patch
---

fix(favicon): make the package importable on the server and hydration-safe (#1181)

`FaviconLink` was shipped as client-compiled JSX, so importing the package on the server threw, and on the client it couldn't claim the server-rendered `<link>`. It now renders through `@solidjs/web`'s `dynamic`, which works on both sides. The client-only effects behind `createFavicon`, `createFaviconScheme`, `createFaviconAnimation`, `createFaviconBadge` and `createFaviconProgress` are now `transparent`, and their reactive state starts at the server's values when hydrating and updates on `onSettled`.
