---
"@solid-primitives/filesystem": patch
---

fix(filesystem): return the adapter's value from the first sync read (#1181)

`createSyncFileSystem`'s `getType`, `readdir` and `readFile` wrote their signal inside the read and returned it, but a signal write only becomes visible at the next flush, so the first read returned `undefined` on the client while the server rendered the value. Hydrating a `<Show>` keyed on a read built the wrong branch, and a `readdir` read in render re-ran forever while hydrating. A first read now seeds the signal with the adapter's value and returns it, and a refresh returns the fresh value directly.
