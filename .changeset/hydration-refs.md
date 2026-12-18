---
"@solid-primitives/refs": patch
---

fix(refs): hydrate `<Ref>` and `<Refs>` children in place (#1181)

`<Ref>` and `<Refs>` used to resolve their children only on the client, and created an effect the server never did, so in server-rendered apps their children (and everything after them) were rebuilt as detached elements instead of hydrating. They now resolve the children on the server too, and their client-only effect is `transparent`, so the server-rendered elements hydrate and are what `ref` receives. The docs of `resolveElements` and `resolveFirst` now note that element properties like `localName` can't be rendered while hydrating, since the server's items aren't DOM elements.
