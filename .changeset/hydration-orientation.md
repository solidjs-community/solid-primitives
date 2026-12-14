---
"@solid-primitives/orientation": patch
---

fix(orientation): read the server's defaults while hydrating (#1181)

`createOrientation` read the live orientation as soon as it ran on the client, but the server can only render the defaults (`0`, `"portrait-primary"`), and Solid doesn't patch text that differs while hydrating, so a rendered orientation stayed at the server's value until the device rotated. It now returns the defaults until hydration settles, then the live orientation. Client-only apps get the live value at once, as before.
