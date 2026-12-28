---
"@solid-primitives/event-listener": patch
---

WindowEventListener, DocumentEventListener: follow a handler prop that changes, as the README says. The prop was read once on mount, so a new handler was ignored and a handler that started as `undefined` was never attached.
