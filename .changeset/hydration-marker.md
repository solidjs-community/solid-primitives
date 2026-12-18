---
"@solid-primitives/marker": patch
---

fix(marker): hydrate highlighted matches wherever `highlight` is called (#1181)

`createMarker` created each match's root under the owner it was created in, an ancestor of wherever the returned function runs. Solid numbers such roots by when they run, so the server and the hydrating client gave the rendered matches different hydration ids: the `<mark>`s were created detached, the server's copies never updated, and every hydration logged `RUN_WITH_ANCESTOR_OWNER`. The match roots now live under a dedicated scope created with the marker, so they take the same ids on both sides, whether `highlight` is called in the component's JSX or inside `<Show>`, `<For>` or a child component.
