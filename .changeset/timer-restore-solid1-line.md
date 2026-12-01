---
"@solid-primitives/timer": patch
---

Restore a Solid 1 build of `@solid-primitives/timer` in the 1.x line (#1151).

`1.4.5` and `1.5.0` were published with `solid-js@^2.0.0` and `@solidjs/web@^2.0.0` peers, so projects on Solid 1 that accept `^1.x` installed a Solid 2 build next to their Solid 1 runtime. This release is the `1.4.4` code again (no source change) with the `solid-js@^1.6.12` peer, published above the Solid 2 builds so that `^1.x` resolves to it. `package.json` is set to `1.5.0` before this changeset, only so that the release number skips the two versions that already exist.

Use `@solid-primitives/timer@2` for Solid 2.
