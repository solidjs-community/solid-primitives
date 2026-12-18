---
"@solid-primitives/memo": patch
---

fix(memo): make createLazyMemo and createPureReaction id-free during hydration (#1181)

On the server `createLazyMemo` is a plain closure and `createPureReaction`'s `track()` does nothing, but on the client they created a memo and a reaction that each took a hydration id, so every element rendered after them failed to hydrate. Both client nodes are now `transparent`. This also fixes `createLatestMany`, which is built on `createLazyMemo`.
