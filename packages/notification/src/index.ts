import {
  action,
  affects,
  createOptimistic,
  createSignal,
  isHydrating,
  onCleanup,
  runWithOwner,
  type Accessor,
} from "solid-js";
import { isServer } from "@solidjs/web";
import {
  INTERNAL_OPTIONS,
  isDev,
  noop,
  access,
  createHydrationEndTracker,
  onClientSettled,
  type MaybeAccessor,
} from "@solid-primitives/utils";
import { createPermission } from "@solid-primitives/permission";

/**
 * Returns `true` when the [Notifications API](https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API)
 * is available in the current environment.
 */
export const isNotificationSupported = (): boolean => !isServer && "Notification" in window;

/**
 * Non-reactive notification helper. No Solid lifecycle dependency.
 * Both returned functions are no-ops / return `null` when the API is unavailable.
 *
 * Permission must be `"granted"` before calling `show()` — use
 * `createNotificationPermission` to request it reactively.
 *
 * @param title Notification title.
 * @param options Standard `NotificationOptions` (body, icon, tag, etc.).
 * @returns `[show, close]` — `show()` creates and returns the `Notification`
 *   (or `null` when permission is not `"granted"`); `close()` dismisses it.
 *
 * @example
 * ```ts
 * const [show, close] = makeNotification("New message", { body: "Hello!" });
 * button.addEventListener("click", () => show());
 * ```
 */
export function makeNotification(
  title: string,
  options?: NotificationOptions,
): [show: () => Notification | null, close: VoidFunction] {
  if (!isNotificationSupported()) return [() => null, noop];

  let current: Notification | undefined;
  let closeHandler: VoidFunction | undefined;

  const close: VoidFunction = () => {
    if (current && closeHandler) {
      current.removeEventListener("close", closeHandler);
      closeHandler = undefined;
    }
    current?.close();
    current = undefined;
  };

  const show = (): Notification | null => {
    if (Notification.permission !== "granted") {
      if (isDev)
        // oxlint-disable-next-line no-console
        console.warn(
          `[@solid-primitives/notification] show() called with Notification.permission "${Notification.permission}" — must be "granted".`,
        );
      return null;
    }
    close();
    const n = new Notification(title, options);
    current = n;
    closeHandler = () => {
      if (current === n) {
        current = undefined;
        closeHandler = undefined;
      }
    };
    n.addEventListener("close", closeHandler);
    return n;
  };

  return [show, close];
}

/** Event handler callbacks for `createNotification`. */
export type NotificationEventHandlers = {
  /** Called when the user clicks the notification. */
  onClick?: (notification: Notification) => void;
  /** Called when the notification is dismissed, whether by the user, the OS, or `close()`. */
  onClose?: (notification: Notification) => void;
  /** Called when the notification fails to display. */
  onError?: (notification: Notification) => void;
};

/**
 * Reactive notification primitive tied to the current reactive owner.
 *
 * Accepts reactive `title` and `options` — their current values are read each
 * time `show()` is called. The `notification` accessor tracks the live
 * `Notification` instance, updating to `null` when it is dismissed or closed.
 * The notification is closed automatically on owner disposal.
 *
 * Permission must be `"granted"` before calling `show()` — use
 * `createNotificationPermission` to request it reactively.
 *
 * @param title Notification title, or a reactive accessor returning one.
 * @param options Standard `NotificationOptions`, or a reactive accessor.
 * @param handlers Optional event callbacks (`onClick`, `onClose`, `onError`).
 * @returns `{ show, close, notification, supported }`. `supported` reads `false` while
 *   hydrating, as on the server; read it as a property (`n.supported`) in JSX or a tracked scope
 *   to pick up the client's value once the part of the page that created it has hydrated.
 *
 * @example
 * ```ts
 * const { show, close, notification } = createNotification(
 *   () => `You have ${unread()} messages`,
 *   { icon: "/icon.png" },
 *   { onClick: () => window.focus() },
 * );
 * ```
 */
export function createNotification(
  title: MaybeAccessor<string>,
  options?: MaybeAccessor<NotificationOptions>,
  handlers?: NotificationEventHandlers,
): {
  show: () => Notification | null;
  close: VoidFunction;
  notification: Accessor<Notification | null>;
  supported: boolean;
} {
  if (!isNotificationSupported()) {
    return { show: () => null, close: noop, notification: () => null, supported: false };
  }

  // The server always renders `supported` as `false`, and Solid doesn't patch values that differ
  // while hydrating, so a read while hydrating returns `false` (#1181). A getter keeps the
  // `boolean` type while staying reactive where it is read as `n.supported` (in JSX or another
  // tracked scope).
  //
  // Created while hydrating, `live` starts at the server's `false` and flips once this hydration
  // pass settles (the shell's `hydrate()`, or the streamed boundary that created it), not when the
  // whole page has: readers that are already interactive switch while other boundaries are still
  // streaming. A boundary that claims later reads `false` (Solid's snapshot of `live`, and the
  // `isHydrating()` branch) and re-runs once its claim ends. `isHydrating()` is read outside
  // `runWithOwner(null)`, where it would always be `false`.
  // Created outside hydration (e.g. in a module-level root), `live` is `true` from the start: a
  // read while hydrating still returns `false`, and re-runs when hydration ends.
  const trackHydrationEnd = createHydrationEndTracker();
  const hydrating = isHydrating();
  const [live, setLive] = runWithOwner(null, () => createSignal(!hydrating, INTERNAL_OPTIONS));
  if (hydrating) onClientSettled(() => void setLive(true));

  const [notification, setNotification] = createSignal<Notification | null>(null, INTERNAL_OPTIONS);
  let current: Notification | null = null;
  let currentCleanup: VoidFunction | undefined;

  const close: VoidFunction = () => {
    const notification = current;
    currentCleanup?.();
    currentCleanup = undefined;
    notification?.close();
    current = null;
    setNotification(null);
    if (notification) handlers?.onClose?.(notification);
  };

  const show = (): Notification | null => {
    if (Notification.permission !== "granted") {
      if (isDev)
        // oxlint-disable-next-line no-console
        console.warn(
          `[@solid-primitives/notification] show() called with Notification.permission "${Notification.permission}" — must be "granted".`,
        );
      return null;
    }
    close();
    const n = new Notification(access(title), access(options));
    current = n;

    const onCloseEvent = () => {
      if (current === n) {
        currentCleanup?.();
        currentCleanup = undefined;
        current = null;
        setNotification(null);
        handlers?.onClose?.(n);
      }
    };

    n.addEventListener("close", onCloseEvent);
    const cleanups: VoidFunction[] = [() => n.removeEventListener("close", onCloseEvent)];

    if (handlers?.onClick) {
      const h = () => handlers.onClick!(n);
      n.addEventListener("click", h);
      cleanups.push(() => n.removeEventListener("click", h));
    }

    if (handlers?.onError) {
      const h = () => handlers.onError!(n);
      n.addEventListener("error", h);
      cleanups.push(() => n.removeEventListener("error", h));
    }

    currentCleanup = () => cleanups.forEach(fn => fn());
    setNotification(n);
    return n;
  };

  onCleanup(close);

  return {
    show,
    close,
    notification,
    get supported() {
      // Read before the branch, so a reader served `false` still re-runs when `live` flips.
      const value = live();
      if (isHydrating()) {
        trackHydrationEnd();
        return false;
      }
      return value;
    },
  };
}

/**
 * Reactive notification permission manager built on `createPermission`.
 *
 * The `permission` accessor reflects the live state from the browser
 * [Permissions API](https://developer.mozilla.org/en-US/docs/Web/API/Permissions_API)
 * and updates automatically whenever permission changes — including after
 * `requestPermission()` resolves or the user edits browser settings.
 *
 * Permission values follow the Permissions API vocabulary: `"granted"`,
 * `"denied"`, `"prompt"` (not yet asked), or `"unknown"` while the query
 * is still resolving. Note that the Notifications API uses `"default"` for
 * the same concept that the Permissions API calls `"prompt"`.
 *
 * @returns `{ permission, requestPermission, pending }`
 *
 * @example
 * ```ts
 * const { permission, requestPermission } = createNotificationPermission();
 *
 * <Show when={permission() !== "granted"}>
 *   <button onClick={requestPermission}>Enable notifications</button>
 * </Show>
 * ```
 */
export function createNotificationPermission(): {
  permission: Accessor<PermissionState | "unknown">;
  requestPermission: () => Promise<void>;
  pending: Accessor<boolean>;
} {
  if (!isNotificationSupported()) {
    return {
      permission: () => "unknown" as const,
      requestPermission: () => Promise.resolve(),
      pending: () => false,
    };
  }

  const permission = createPermission("notifications");
  const [pending, setPending] = createOptimistic(false, INTERNAL_OPTIONS);

  // createPermission tracks state via the change event — no manual update needed.
  // affects(permission) additionally makes isPending(permission) read true for the whole
  // request (the standard idiom for callers who don't want the bespoke `pending` accessor),
  // alongside the existing manual `pending` signal kept for backward compatibility.
  const requestPermission = action(function* () {
    setPending(true);
    affects(permission);
    try {
      yield Notification.requestPermission();
    } finally {
      setPending(false);
    }
  });

  return { permission, requestPermission, pending };
}
