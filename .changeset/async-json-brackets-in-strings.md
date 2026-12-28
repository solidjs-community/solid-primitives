---
"@solid-primitives/async": patch
---

Fix `fromJSONStream` dropping values when a string contains `[`, `{` or an escaped quote.
