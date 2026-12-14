---
"@solid-primitives/script-loader": patch
---

fix(script-loader): make createScriptLoader's effect id-free during hydration (#1181)

`createScriptLoader` creates nothing on the server, but on the client its render effect took a hydration id, so every element rendered after the call in a server-rendered component failed to hydrate. The effect is now `transparent`, so it takes no id.
