---
"@solid-primitives/selection": patch
---

Setting the selection to an input without a text selection, such as `type="number"` or `type="email"`, focuses it. It threw an `InvalidStateError`.
