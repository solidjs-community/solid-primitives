---
"@solid-primitives/virtual": patch
---

`scrollToIndex` reads the list untracked, so calling it from an effect callback no longer warns `STRICT_READ_UNTRACKED`.
