---
"@solid-primitives/focus": patch
---

Fix `createPressKeepsFocus` throwing `[CLEANUP_IN_FORBIDDEN_SCOPE]` when used as a JSX ref (`<div ref={createPressKeepsFocus()}>`). The ref callback now only attaches the listeners; their removal is registered once in the factory's owner.
