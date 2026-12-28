---
"@solid-primitives/storage": patch
---

On the server, `cookieStorage` now sends one `Set-Cookie` header per cookie instead of joining them
with commas, writes to the headers from the `getResponseHeaders` option, and reads back a newly written
value when the request carried a cookie of the same name.
