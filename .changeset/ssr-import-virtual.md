---
"@solid-primitives/virtual": patch
---

Fix importing the package on the server. The published build compiled JSX to DOM templates only, so importing it during SSR threw "Client-only API called on the server side". The `node`, `worker` and `deno` export conditions now resolve to a server-compiled build in `dist/server`.
