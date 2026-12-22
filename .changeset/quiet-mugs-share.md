---
"@solid-primitives/share": patch
---

Fix `createSocialShare`: `close()` and repeated `share()` calls now close the popup instead of the controller window, `isSharing` turns false when the popup is closed, and the X/Twitter, Facebook and SMS link adjustments now apply.
