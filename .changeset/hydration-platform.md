---
"@solid-primitives/platform": patch
---

fix(platform): document how to render platform flags in server-rendered apps (#1181)

The flags are constants that are `false` on the server, and Solid doesn't patch values that differ while hydrating, so a flag read during render keeps the server's `false` (or fails to hydrate when it decides structure). The README now explains this and shows how to render a flag hydration-safely with `createHydrationSettled` from `@solid-primitives/utils`.
