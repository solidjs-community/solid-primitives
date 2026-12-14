---
"@solid-primitives/pagination": minor
---

createPagination: add the `hideEllipsisWithoutRoom` option. With `showEllipsis`, a `maxPages` below 5 has no room for the first and last page, both ellipses and the current page, so some of them are missing (e.g. page 7 of 10 with `maxPages: 4` shows `1 ... ... 10`). With the new option, a `maxPages` below 5 shows no ellipsis, as if `showEllipsis` was false. Without it, nothing changes.
