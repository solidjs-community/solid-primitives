---
"@solid-primitives/storage": patch
---

On the server, `cookieStorage` now sends one `Set-Cookie` header per cookie instead of joining them
with commas, and writes to the headers from the `getResponseHeaders` option.
