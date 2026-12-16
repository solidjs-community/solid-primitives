---
"@solid-primitives/clipboard": minor
---

`writeClipboard` falls back to `document.execCommand("copy")` for strings when the async Clipboard API is unavailable (insecure contexts, some webviews, older browsers). A new optional `container` option, also accepted by `createCopyToClipboard`, sets where the fallback's temporary textarea is mounted, so copying from inside a focus-trapped dialog keeps focus there. The `copyToClipboard` directive now writes through `writeClipboard` by default, so it gets the fallback too.
