---
"@solid-primitives/pagination": patch
---

fix(pagination): start `createInfiniteScroll` at the server's page count while hydrating (#1181)

Without an explicit `initialPageCount`, `createInfiniteScroll` starts at `0` pages while hydrating (matching the server) and requests the first page in `onSettled`. An explicit `initialPageCount` is used as-is on both sides.
