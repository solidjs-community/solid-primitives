---
"@solid-primitives/interaction": patch
---

fix(interaction): keep the root visible in `ariaHideOutside` when a target is in a shadow root

`ariaHideOutside` and `createHideOutside` decided which ancestors to leave visible with `node.contains(target)`, which cannot see into a shadow root. With a target rendered inside one, no ancestor matched, so `root` (by default `document.body`) and the shadow host were themselves given `aria-hidden="true"`, hiding the target along with everything else. Containment is now composed, so the host and its ancestors stay visible while the rest of the light DOM is hidden as before.
