---
"@solid-primitives/focus": patch
---

`createPressKeepsFocus` attaches its listeners once per element when the same element is passed to the ref again. The docs now say that listeners are removed only when the factory's owner is disposed, so an element that can unmount and remount should get its own factory inside that branch.
