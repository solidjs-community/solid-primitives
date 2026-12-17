---
"@solid-primitives/orientation": patch
---

fix(orientation): read the server's defaults while hydrating (#1181)

`createOrientation` read the live orientation as soon as it ran on the client, but the server can only render the defaults (`0`, `"portrait-primary"`), and Solid doesn't patch text that differs while hydrating, so a rendered orientation stayed at the server's value until the device rotated. A read made while hydrating now returns the defaults, and the reader re-runs with the live orientation as soon as it changes or once hydration ends, so already-interactive parts of the page don't wait for streamed boundaries still loading. Client-only apps get the live value at once, as before.
