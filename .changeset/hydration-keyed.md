---
"@solid-primitives/keyed": patch
---

fix(keyed): make `Key` and `keyArray` hydrate their rows (#1181)

On the server, `keyArray` (and so `<Key>`) used a shortcut that mapped the list eagerly, without the per-item roots the client creates. The hydration ids didn't match, so every row and every element rendered after the list stayed a dead server copy. The server now runs the same code as the client, so both build the same owner tree and the rows hydrate.
