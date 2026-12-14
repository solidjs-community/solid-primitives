---
"@solid-primitives/storage": patch
---

fix(storage): explain hydrating server-readable storages like cookieStorage (#1181)

With a storage the server can read too, such as `cookieStorage` with the request's `Cookie` header, the server renders the stored value while the hydrating client still reads the initial value until the next update, so a stored value that decides structure fails to hydrate. The README now covers this case and recommends the `hydrated` option for it.
