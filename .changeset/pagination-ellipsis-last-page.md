---
"@solid-primitives/pagination": patch
---

createPagination: with `showEllipsis`, always show the last page, also when the visible pages end one page before it (e.g. page 16 of 20 with `maxPages: 7` showed `1 ... 15 16 17 18 19`, without `20`).
