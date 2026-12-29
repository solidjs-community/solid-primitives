---
"@solid-primitives/range": patch
---

`createNumericRange`, `mapRange` and `indexRange` no longer add an item to a range with a fractional step because of a rounding error. `createNumericRange(0, 1, 0.1)` has 10 items instead of 11, and `createNumericRange(1, 0, 0.1)` starts at `1` instead of `1.0999999999999999`.

`mapRange` keeps the items of unchanged numbers when a fractional range updates, and calls `mapFn` in output order for descending ranges.
