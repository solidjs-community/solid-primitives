---
"@solid-primitives/filesystem": patch
---

Stop shipping a copy of `@tauri-apps/api`'s `fs.d.ts` in `dist/node_modules`. `makeTauriFileSystem`'s `options` parameter now uses a structurally identical local type instead of `FsDirOptions` from `@tauri-apps/api` (a devDependency), so the published types no longer reference a bundled dependency.
