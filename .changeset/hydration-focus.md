---
"@solid-primitives/focus": patch
---

fix(focus): keep `createRovingScope` from breaking hydration (#1181)

`createRovingScope` created a client-only effect that took a hydration id the server never took, so in a server-rendered app every element after a toolbar, menu or listbox stayed dead and the roving tabindex never activated. The server now returns an inert stub with no reactive nodes and the client effects are `transparent`, so they take no id. `createFocusSignal` drops its server placeholder owner the same way. While hydrating, `scope.active()` reads `undefined` and `createFocusSignal` reads `false`, as the server rendered them, and both switch to the live value once hydration has settled.
