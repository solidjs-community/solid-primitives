---
"@solid-primitives/drag-drop": patch
---

fix(drag-drop): keep hydration ids aligned in server-rendered apps (#1181)

`createDragContext`, `createDraggable`, `createDroppable`, `createNativeDroppable` and `createSortable` no longer shift the hydration ids of the elements rendered after them, so draggables, drop zones and their siblings hydrate in place instead of being rebuilt as detached elements. Their client-only effects are now `transparent`, the context's lookup projections live in a detached root, and the context `Provider` renders the same context on the server as on the client, so its children hydrate too. This also fixes `createDropzone` in `@solid-primitives/upload`.
