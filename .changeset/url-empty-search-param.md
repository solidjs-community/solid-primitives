---
"@solid-primitives/url": patch
---

getSearchParamsRecord: keep an empty value when the same name repeats. `?foo=&foo=bar` used to become `{ foo: "bar" }` because an empty first value was treated as missing.
