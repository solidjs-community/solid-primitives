---
"@solid-primitives/cursor": patch
---

fix(cursor): make cursor effects client-only and id-free during hydration (#1181)

`createElementCursor`, `createBodyCursor` and `createDragCursor` no longer shift the hydration ids of the elements rendered after them in server-rendered apps: their client-only effects are now `transparent`. `cursorRef` no longer creates a placeholder owner on the server to balance its client effect; that effect is transparent too.
