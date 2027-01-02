---
"@solid-primitives/marker": patch
---

`makeSearchRegex` matches words in all languages. It removed every letter outside of ASCII, so a search for `Müller` looked for `Mller`, and one for `привет` or `東京` never matched.
