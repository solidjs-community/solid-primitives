---
"@solid-primitives/i18n": patch
---

resolveTemplate: replace placeholders in a single pass with literal values so `$` replacement patterns (`$$`, `$&`, `$'`, `` $` ``), placeholders inside values, and regex characters in keys are not misinterpreted.
