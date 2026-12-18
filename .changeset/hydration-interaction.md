---
"@solid-primitives/interaction": patch
---

fix(interaction): keep `createInertOthers` from breaking hydration (#1181)

`createInertOthers` creates nothing on the server, but its client effect took a hydration id, so every element rendered after it in a server-rendered app missed its server twin and stayed dead (and the inert sweep could then crash on a detached target). The effect is now `transparent`, so it takes no hydration id.
