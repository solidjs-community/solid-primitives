---
"@solid-primitives/script-loader": patch
---

`src` values like `./script.js`, `../js/script.js`, `blob:…` and `data:…` are now loaded as URLs. Code that starts with a `/* */` comment or has more than one line is no longer loaded as a URL.
