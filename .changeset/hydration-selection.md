---
"@solid-primitives/selection": patch
---

fix(selection): keep hydration ids and the server's value while hydrating (#1181)

`createSelection` no longer shifts the hydration ids of the elements rendered after it: its client-only effect is now `transparent`. While hydrating, `selection()` reads `[null, NaN, NaN]`, as on the server, even if the document already has a selection (an autofocused input, say). Reads made after that return the real selection, so a reader in a part of the page that has already hydrated sees it without waiting for streamed boundaries still pending elsewhere, and a reader served the server's value re-runs on the next selection change or when hydration ends.
