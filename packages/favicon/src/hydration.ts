import { type Accessor, isHydrating } from "solid-js";
import { createHydrationSettled, createHydrationEndTracker } from "@solid-primitives/utils";

/**
 * Chooses between what the server rendered and the client's own value for a returned accessor.
 * Call it on the client path only (after the `isServer` guard): Solid doesn't patch values that
 * differ while hydrating, so until hydration settles every read returns `server()` (#1181).
 *
 * `settled()` is tracked, so readers switch once hydration settles. `isHydrating()` covers a
 * primitive created outside hydration (whose `settled()` is always `true`) but read during it:
 * those readers track `client()` and the end of hydration, so they switch when either happens.
 */
export function createHydratedValue<T>(server: () => T, client: () => T): Accessor<T> {
  const settled = createHydrationSettled();
  const trackHydrationEnd = createHydrationEndTracker();
  return () => {
    if (!settled() || isHydrating()) {
      if (isHydrating()) trackHydrationEnd();
      client();
      return server();
    }
    return client();
  };
}
