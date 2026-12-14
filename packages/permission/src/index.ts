import {
  type Accessor,
  createEffect,
  createSignal,
  onCleanup,
  onHydrationEnd,
  runWithOwner,
} from "solid-js";
import { sharedConfig } from "solid-js/internal";
import { isServer } from "@solidjs/web";

/**
 * Querying the permission API
 *
 * @param name permission name (e.g. "microphone") or a PermissionDescriptor object (`{ name: ... }`)
 * @returns "unknown" | "denied" | "granted" | "prompt"
 */
export const createPermission = (
  name: PermissionDescriptor | PermissionName | "microphone" | "camera",
): Accessor<PermissionState | "unknown"> => {
  if (isServer) {
    return () => "unknown";
  }
  const [permission, setState] = createSignal<PermissionState | "unknown">("unknown", {
    ownedWrite: true,
  });
  // Until hydration ends, the value has to stay at the server's "unknown": Solid doesn't patch
  // values that differ while hydrating, and a streamed <Loading> boundary may still be claiming
  // DOM the server rendered with "unknown" after the query resolved (#1181). So a state that
  // arrives while hydration is in progress (including pending boundaries) is held back and
  // written once it ends. The write is gated rather than the read so that `permission` stays a
  // real signal accessor, which callers can pass to `affects()` (createNotificationPermission does).
  let held: PermissionState | "unknown" | undefined,
    disposed = false;
  onCleanup(() => (disposed = true));
  const setPermission = (state: PermissionState | "unknown") => {
    if (!sharedConfig.isHydrationInProgress?.()) return void setState(state);
    if (held === undefined)
      onHydrationEnd(() => {
        const state = held!;
        held = undefined;
        if (!disposed) runWithOwner(null, () => setState(state));
      });
    held = state;
  };
  const [status, setStatus] = createSignal<PermissionStatus | undefined>(undefined, {
    ownedWrite: true,
  });
  // oxlint-disable-next-line @typescript-eslint/no-unnecessary-condition
  if (navigator) {
    navigator.permissions
      .query(typeof name === "string" ? { name } : name)
      .then(s => setStatus(() => s))
      .catch(error => {
        if (error.name !== "TypeError" || (name !== "microphone" && name !== "camera")) {
          return;
        }
        // firefox will not allow us to read media permissions,
        // so we need to wrap getUserMedia in order to get them:
        // TODO: only set to prompt if devices are available
        setPermission("prompt");
        const constraint = name === "camera" ? "video" : "audio";
        const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = constraints =>
          constraints?.[constraint]
            ? getUserMedia(constraints)
                .then(stream => (setPermission("granted"), stream))
                .catch(error => {
                  if (/not allowed/.test(error.message)) {
                    setPermission("denied");
                  }
                  return Promise.reject(error);
                })
            : getUserMedia(constraints);
      });
    let removeChangeListener: VoidFunction | undefined;

    // Client-only: it only follows the PermissionStatus, so it is `transparent` and takes no
    // hydration id the server (which returns above) never took (#1181).
    createEffect(
      () => status(),
      currentStatus => {
        removeChangeListener?.();
        removeChangeListener = undefined;
        if (currentStatus) {
          setPermission(currentStatus.state);
          const listener = () => setPermission(currentStatus.state);
          currentStatus.addEventListener("change", listener);
          removeChangeListener = () => currentStatus.removeEventListener("change", listener);
        }
      },
      { transparent: true },
    );

    onCleanup(() => removeChangeListener?.());
  }
  return permission;
};
