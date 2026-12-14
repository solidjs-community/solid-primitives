---
"@solid-primitives/selection": patch
---

fix(selection): keep hydration ids and the server's value while hydrating (#1181)

`createSelection` no longer shifts the hydration ids of the elements rendered after it: its client-only effect is now `transparent`. While hydrating, `selection()` reads `[null, NaN, NaN]`, as on the server, even if the document already has a selection (an autofocused input, say), and switches to the real selection once hydration settles.
