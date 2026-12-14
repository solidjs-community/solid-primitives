---
"@solid-primitives/upload": patch
---

fix(upload): keep hydration ids aligned in server-rendered apps (#1181)

`createFileUploader` no longer shifts the hydration ids of the elements rendered after it: its aggregate `progress` and `status` are now plain getters instead of client-only memos, and read the same values as on the server while hydrating. `createDropzone` and `dropzone` hydrate in place too, through the fixed `createNativeDroppable` in `@solid-primitives/drag-drop`.
