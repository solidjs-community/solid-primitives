---
"@solid-primitives/scroll": patch
---

Skip scrollbar shift compensation (`paddingRight`/`marginRight` and `--scrollbar-width`) in `createPreventScroll` when `document.documentElement` has `scrollbar-gutter: stable` (including `stable both-edges`), avoiding double offset when the browser already reserves the gutter under `overflow: hidden`.
