---
"@solid-primitives/focus": patch
---

fix(focus): keep `createRovingScope` and `createFocusSignal` from breaking hydration (#1181)

`createRovingScope` created client-only effects that took hydration ids the server never took, shifting ids for elements rendered after a toolbar, menu or listbox. Its client effects are now `transparent`, and `createFocusSignal` uses a `transparent` effect instead of a server placeholder owner.
