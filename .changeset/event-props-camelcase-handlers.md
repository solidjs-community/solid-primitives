---
"@solid-primitives/event-props": major
---

Fix `createEventProps` handlers never firing in Solid 2.0. The returned handler props were lowercase (`onclick`, `onmousedown`), which Solid 2.0 treats as plain attributes: spreading them onto an element (`<div {...eventProps}>`) never attached a listener, so the event store stayed `undefined`, the server HTML serialized each setter's source as an attribute, and hydration logged `[LOWERCASE_EVENT_ATTRIBUTE]`.

Handler props are now `on` + the capitalized event name (`onClick`, `onMousedown`, `onKeydown`), which Solid 2.0 recognizes as event handlers.

**Breaking:** the keys of the returned props object (and the `EventProps` type) changed. Code that read a handler directly, e.g. `onMouseDown={eventProps.onmousedown}`, must use the new name: `onMouseDown={eventProps.onMousedown}`. Spreading `{...eventProps}` needs no change and now works. The handler parameter in the `EventProps` type is now `Event` (the handler is the store setter and accepts any event), so the props type-check when spread onto JSX elements whose handler event types differ from `HTMLElementEventMap` (for example, Solid types `onClick` with `MouseEvent`, while `HTMLElementEventMap["click"]` is `PointerEvent`).
