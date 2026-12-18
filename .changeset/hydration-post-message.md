---
"@solid-primitives/post-message": patch
---

fix(post-message): make createPostMessage's attach effect id-free during hydration (#1181)

`createPostMessage` returns inert stubs on the server, but on the client the effect that attaches the channel took a hydration id, so every element rendered after the call failed to hydrate. The effect is now `transparent`, so it takes no id. `message()` still reads `undefined` while hydrating, as on the server.
