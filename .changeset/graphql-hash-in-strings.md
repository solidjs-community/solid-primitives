---
"@solid-primitives/graphql": patch
---

Fix `gql` cutting the query at a `#` inside a string, such as `color: "#fff"`.
