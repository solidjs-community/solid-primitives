---
"@solid-primitives/keyed": patch
"@solid-primitives/range": patch
---

Create item and fallback roots under a dedicated list owner (`createRoot(() => getOwner())` + `runWithOwner`) instead of the recomputing `createMemo` owner, preventing kept items from being disposed on updates and avoiding Solid 2.0.6 zombie-parking cycles.
