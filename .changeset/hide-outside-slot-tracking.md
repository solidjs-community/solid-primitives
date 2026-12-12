---
"@solid-primitives/interaction": patch
---

fix(interaction): track slot assignment in `ariaHideOutside` as it changes

1.2.1 kept light DOM content slotted into a target visible by adding it to the call's permanent allowlist, so content moved out of the slot was never hidden again. Slot assignment is now recomputed on every mutation batch, on `slotchange` (from any shadow root enclosing a target) and when a stacked layer resumes:

- Content that leaves a target's slot (moved out, a `slot` attribute change, its slot removed or renamed) is hidden again.
- Content this call hid that is later slotted into a target (moved in, a `slot` attribute change, a slot rendered later) is revealed, along with descendants the walk hid one by one.
- A target that is itself a `<slot>` keeps its assigned content visible.
