---
"@solid-primitives/date": patch
---

`getCountdown` now rounds every unit toward zero, so a negative difference (a target in the past) reads as the same breakdown with a minus sign. 90 minutes past the target used to give `days: -1, hours: -2, minutes: -30`; it now gives `days: 0, hours: -1, minutes: -30`.
