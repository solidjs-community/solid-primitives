---
"@solid-primitives/interaction": patch
---

fix(interaction): keep light DOM content slotted into an `ariaHideOutside` target visible

When a target inside a shadow root contains a `<slot>`, the host's light DOM children assigned to it are rendered inside the target, but the walk treated them as outside and gave them `aria-hidden="true"`, leaving the dialog empty in the accessibility tree. Elements assigned to slots in a target (following forwarded slots) are now kept visible, including ones added later.
