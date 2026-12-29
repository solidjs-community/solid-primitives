---
"@solid-primitives/cookies": patch
"@solid-primitives/storage": patch
---

Fix cookies with special regex characters in their name, like `app.theme` or `$theme`, not being found or returning the value of another cookie.
