---
"@solid-primitives/transition-group": patch
---

fix(transition-group): stop bundling `@solidjs/web` and keep later siblings hydrating (#1181)

The published build bundled a browser copy of `@solidjs/web`, so the server ran the client code path and the client shipped a second copy of the renderer. `@solidjs/web` is now a peer dependency, as in the other packages. The client-only render effect behind `createSwitchTransition` and the memo behind `createListTransition` are now `transparent`, so they take no hydration id and the elements rendered after a transition hydrate. Both still return exactly what the server rendered while hydrating, `appear` included.
