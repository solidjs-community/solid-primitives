---
"@solid-primitives/history": patch
---

fix(history): keep `createUndoHistory` from shifting hydration ids (#1181)

On the client, `createUndoHistory` created a memo per source and a derived store that the server never created, so every element rendered after it in the same component missed its server-rendered twin and stayed dead after hydration. The memos are now `transparent` and the history store lives in a detached root, so neither takes a hydration id.
