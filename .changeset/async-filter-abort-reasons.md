---
"@solid-primitives/async": patch
---

Fix `filterAbortError` re-throwing when a request was aborted by a refetch, a timeout, a chained signal or `abort(reason)`.
