---
"@solid-primitives/range": patch
---

`indexRange` and `mapRange` return a new array when the number of items changes, so `<IndexRange>` adds and removes elements and a `<Range>` without a `fallback` shows its items right after an empty range. A `createNumericRange` that is read through a memo updates after an empty range too.
