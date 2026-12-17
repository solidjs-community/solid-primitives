---
"@solid-primitives/pagination": patch
---

fix(pagination): start createInfiniteScroll at the server's page count while hydrating (#1181)

Without an explicit `initialPageCount`, `createInfiniteScroll` requests no pages on the server and one in the browser. A client hydrating server-rendered HTML used to request the first page at once, so `pageCount()` read `1` where the server rendered `0` and the first page's elements were created detached instead of claiming server markup. It now starts at `0` while hydrating and requests the first page in the next frame, after the pass that hydrated it (streamed boundaries still pending elsewhere on the page don't hold it back). An explicit `initialPageCount` is used as-is on both sides.
