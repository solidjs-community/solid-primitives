import { action, affects, createMemo, refresh, untrack, type Accessor } from "solid-js";
import { isServer } from "@solidjs/web";
import type { OpContext } from "./adapter.ts";
import { useCommerce, type Commerce } from "./context.ts";
import { CommerceError, isCommerceError } from "./errors.ts";
import { computationContext, plainContext } from "./internal/reactive.ts";
import type { Customer, LoginRequest, LoginStep, RegisterRequest } from "./types.ts";

export interface CreateCustomerOptions {
  /** The commerce instance. Default: the nearest `<CommerceProvider>`'s. */
  commerce?: Commerce<any>;
}

export interface LoginOptions {
  /** Navigate with `location.assign` when the step is a `redirect`. Default `true`. */
  navigate?: boolean;
}

/** Reactive customer session. One per commerce instance. */
export interface CustomerApi {
  /** The logged-in customer, or `null` (async; always `null` when the adapter has no customer support). */
  customer: Accessor<Customer | null>;
  isLoggedIn: Accessor<boolean>;
  /** Credential or redirect login. A `redirect` step navigates unless `{ navigate: false }`. An action. */
  login: (request: LoginRequest, options?: LoginOptions) => Promise<LoginStep>;
  /** Finish a redirect login with the callback's query string. An action. */
  completeLogin: (params: URLSearchParams | string) => Promise<LoginStep>;
  /** Present only when `capabilities.customer.register` is true. An action. */
  register?: (request: RegisterRequest) => Promise<LoginStep>;
  logout: () => Promise<void>;
}

/** What changed in the customer session. */
export type SessionChange = "login" | "logout";
type SessionListener = (change: SessionChange) => Promise<void> | void;

const listeners = new WeakMap<Commerce<any>, Set<SessionListener>>();

/**
 * Run `fn` inside every later login/logout action of `commerce` (after the engine call and cart
 * attach, before the cart and customer refresh). Returns an unsubscribe function.
 * @internal Used by `createWishlist` for the login merge.
 */
export function onSessionChange(commerce: Commerce<any>, fn: SessionListener): () => void {
  let set = listeners.get(commerce);
  if (!set) listeners.set(commerce, (set = new Set()));
  set.add(fn);
  return () => void set.delete(fn);
}

const unsupported = (what: string) =>
  new CommerceError("unsupported", `${what} is not supported by this adapter.`);

/**
 * Reactive customer session over `adapter.customer` (one per commerce instance; later calls return
 * the same object).
 *
 * After a login, registration or logout it attaches the cart (`cartAssociation: "explicit"`),
 * merges anonymous wishlists, then refreshes the cart and the customer. Cart lines are never
 * patched across a login: the cart is re-read from the engine. Cart mutations wait while the
 * session changes.
 *
 * ```ts
 * const { customer, login } = createCustomer();
 * await login({ kind: "credentials", email, password });
 * ```
 */
export function createCustomer(o: CreateCustomerOptions = {}): CustomerApi {
  const commerce = o.commerce ?? useCommerce();
  return commerce._lazy("customer", buildCustomer);
}

/** The provider's {@link createCustomer} instance. */
export const useCustomer = (): CustomerApi => createCustomer();

function buildCustomer(commerce: Commerce<any>): CustomerApi {
  const ops = commerce.capabilities.customer ? commerce.adapter.customer : undefined;
  const caps = commerce.capabilities.customer || undefined;

  const ctx = (): OpContext => plainContext(untrack(commerce.market), commerce.sessionStore);

  const customer = createMemo<Customer | null>(
    () => {
      if (!ops) return null;
      return ops.get(computationContext(untrack(commerce.market), commerce.sessionStore));
    },
    { name: "commerce.customer" },
  );
  const isLoggedIn = createMemo(() => customer() !== null, {
    name: "commerce.customer.isLoggedIn",
  });

  const serverOnlyError = () =>
    new CommerceError("unsupported", "Customer mutations cannot run on the server.");

  /** Engine work + cart attach + listeners, run while cart mutations are held. */
  async function sessionWork<T>(
    change: SessionChange,
    call: () => Promise<T>,
    changed: (result: T) => boolean,
  ): Promise<T> {
    return commerce.cart.holdActions(async () => {
      const result = await call();
      if (!changed(result)) return result;
      if (change === "login" && caps?.cartAssociation === "explicit") {
        try {
          await commerce.session.attachCustomer();
        } catch (e) {
          // No cart yet (nothing to attach), or the attach failed: the login itself succeeded and
          // the cart refresh below shows the engine's truth.
          if (!isCommerceError(e, "cart-gone")) reportAttachError(e);
        }
      }
      const set = listeners.get(commerce);
      if (set) await Promise.all([...set].map(fn => Promise.resolve(fn(change)).catch(() => {})));
      return result;
    });
  }

  const loginStep = (step: LoginStep) => step.kind === "done";

  const stepAction = action(function* (run: () => Promise<LoginStep>, navigate: boolean) {
    affects(customer);
    commerce.cart.affects();
    const step: LoginStep = yield sessionWork("login", run, loginStep);
    if (step.kind === "done") {
      refresh(customer);
      commerce.cart.refresh();
    } else if (step.kind === "redirect" && navigate && typeof location !== "undefined")
      location.assign(step.url);
    return step;
  });

  const logoutAction = action(function* () {
    affects(customer);
    commerce.cart.affects();
    yield sessionWork(
      "logout",
      () => ops!.logout(ctx()),
      () => true,
    );
    refresh(customer);
    commerce.cart.refresh();
  });

  const api: CustomerApi = {
    customer,
    isLoggedIn,
    login(request, options) {
      if (isServer) return Promise.reject(serverOnlyError());
      if (!ops || !caps?.login.includes(request.kind))
        return Promise.reject(unsupported(`Login (${request.kind})`));
      return stepAction(() => ops.login(request, ctx()), options?.navigate !== false);
    },
    completeLogin(params) {
      if (isServer) return Promise.reject(serverOnlyError());
      if (!ops?.completeLogin) return Promise.reject(unsupported("Redirect login"));
      const p = typeof params === "string" ? new URLSearchParams(params) : params;
      return stepAction(() => ops.completeLogin!(p, ctx()), false);
    },
    logout() {
      if (isServer) return Promise.reject(serverOnlyError());
      if (!ops) return Promise.reject(unsupported("Logout"));
      return logoutAction();
    },
  };
  if (ops?.register && caps?.register)
    api.register = request =>
      isServer
        ? Promise.reject(serverOnlyError())
        : stepAction(() => ops.register!(request, ctx()), false);
  return api;
}

function reportAttachError(e: unknown) {
  if (typeof console !== "undefined")
    // oxlint-disable-next-line no-console
    console.warn("[commerce] attaching the cart to the customer failed:", e);
}
