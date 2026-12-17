import { type Accessor, isHydrating } from "solid-js";
import { createHydrationEndTracker } from "@solid-primitives/utils";

/**
 * Chooses between what the server rendered and the client's own value for a returned accessor.
 * Call it on the client path only (after the `isServer` guard): Solid doesn't patch values that
 * differ while hydrating, so a read made while claiming server DOM returns `server()` (#1181).
 *
 * The gate is the reader's own `isHydrating()`, not the end of the page's hydration: a reader
 * that is already interactive sees `client()` while streamed boundaries are still pending.
 * `client()` is read before the branch, so a reader served `server()` still re-runs when the
 * client value changes; `trackHydrationEnd()` also re-runs it once hydration ends, for a value
 * that never changes again (e.g. a primitive created in a module-level root).
 */
export function createHydratedValue<T>(server: () => T, client: () => T): Accessor<T> {
  const trackHydrationEnd = createHydrationEndTracker();
  return () => {
    const live = client();
    if (!isHydrating()) return live;
    trackHydrationEnd();
    return server();
  };
}
