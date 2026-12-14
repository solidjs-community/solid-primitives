---
"@solid-primitives/controlled-props": patch
---

Fix importing the package on the server. The published build compiled JSX to DOM templates only, so importing it during SSR threw "Client-only API called on the server side". The `node`, `worker` and `deno` export conditions now resolve to a server-compiled build in `dist/server`. This covers the npm package (Node, workers, and Deno `npm:` imports). The JSR package has no export conditions and still serves the DOM build.

Also removes the `solid` export condition, which pointed at a `dist/index.jsx` that was never built and broke every bundler that resolves it (for example vite-plugin-solid).
