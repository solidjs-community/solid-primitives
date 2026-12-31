---
"@solid-primitives/broadcast-channel": patch
---

Fix `close()` followed by the owner cleanup counting the same user twice, which closed a shared channel while others still used it.

The message listener is now removed with the last callback, so a callback added later no longer receives each message more than once.
