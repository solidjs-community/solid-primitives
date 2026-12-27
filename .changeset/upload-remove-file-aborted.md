---
"@solid-primitives/upload": minor
---

createFileUploader: `removeFile` during an upload now aborts only the removed file's request, and the other files keep uploading. It used to abort every in-flight request and leave the remaining files stuck at `"uploading"`. Removing a name that isn't in the list no longer aborts anything.
