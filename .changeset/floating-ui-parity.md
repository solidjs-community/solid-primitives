---
"@solid-primitives/floating": minor
---

Match Floating UI's `offset`, `flip`, `shift`/`limitShift`, `size`, `hide` and `arrow` geometry (verified against `@floating-ui/core` over ~700k generated cases), so it can replace `@floating-ui/dom` for these middleware.

Breaking changes:

- `shift` axes use Floating UI's names: `mainAxis` (default `true`) shifts along the reference edge, `crossAxis` (default `false`) on the placement axis. They were swapped.
- `offset.crossAxis` is no longer inverted on `-end` placements; use the new `offset.alignmentAxis` for that.
- `flip` also checks the alignment sides (`crossAxis`, default `true`) and tries the opposite alignment (`flipAlignment`, default `true`) before the opposite side, then picks the best fit. New options: `crossAxis`, `flipAlignment`, `fallbackStrategy`.
- `availableWidth` / `availableHeight` follow `size`: the whole boundary on axes `shift` keeps inside, symmetric room on centered placements without `shift`, and negative when nothing fits (no longer clamped to 0).
- The default boundary is the floating element's clipping ancestors instead of only the viewport. Boundary elements clip at their padding box.
- `shift.limit` no longer keeps an unshifted coordinate reachable.
- The arrow padding is capped below half the free space as in Floating UI, and on aligned placements with a small reference the floating element moves (`arrow.alignmentOffset`) so the arrow can still point at it.
- `makeAutoUpdate` calls `update` on setup and tracks reference layout shifts with an `IntersectionObserver` (`layoutShift`, default `true`).

New: `hide` option reporting `middlewareData.hide.referenceHidden` / `escaped`, `arrow.padding` accepts per-side padding.
