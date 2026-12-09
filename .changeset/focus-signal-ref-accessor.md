---
"@solid-primitives/focus": patch
---

Fix `createFocusSignal` with a ref accessor (`createFocusSignal(() => el)`): the target is now resolved after mount, so a plain `let` ref works, the initial state checks the resolved element, and switching a signal-backed target re-reads its focus state. Fix the `makeFocusListener` README example, which threw `CLEANUP_IN_FORBIDDEN_SCOPE` because it was called inside a ref callback (#1162).
