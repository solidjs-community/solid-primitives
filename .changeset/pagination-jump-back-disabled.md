---
"@solid-primitives/pagination": patch
---

createPagination: disable the jump back when it does not fit, like the jump forward. With `jumpPages: 10`, page 10 had the `-10` element enabled, and it only went back 9 pages, to page 1.
