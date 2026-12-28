---
"@solid-primitives/list-state": patch
---

`createListState`, `createMultiSelectListState`: when the active item (or the cursor) is no longer in `items`, the arrow keys start again from the edge of the list. The previous key used to clear the active item, and with Shift it could add `undefined` to the selection. Tab now leaves the list in that state, the same as when nothing is active, instead of moving to the first item.
