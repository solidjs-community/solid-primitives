---
"@solid-primitives/rootless": patch
---

fix(rootless): keep lazily created roots in a fixed hydration slot (#1181)

`createRootPool`, `createSingletonRoot` and `createHydratableSingletonRoot` created their roots on demand directly under the owner they were created in, so a root first requested from a descendant scope (like `<Show>{useCounter()}</Show>`, the documented pool usage) landed among that owner's children wherever the call happened to run. Solid warned with `RUN_WITH_ANCESTOR_OWNER` on every hydration, and the root's hydration id depended on call timing. They now create a dedicated owner up front, on the server and the client alike, and create their roots under it. Primitives created at module level are unchanged.

`createHydratableSingletonRoot` also disposes the root it creates for each call made on the server or while hydrating together with the calling component, and keeps module-level singletons in a `{ transparent: true }` root under the caller while hydrating (checking `isHydrating()`) so callers inside streamed `<Loading>` boundaries stay attached to Solid's claiming context instead of seeing `isHydrating() === false`. Before, those roots (and their listeners) were never disposed when the singleton was created at module level and detached from Solid's claim owner.
