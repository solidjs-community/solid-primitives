---
"@solid-primitives/transition-group": patch
---

Declare `@solidjs/web` as a peer dependency so the build keeps it external. It was only a devDependency, so the browser build of `@solidjs/web` was bundled into `dist` with `isServer = false` baked in, and the primitives ran client code on the server.
