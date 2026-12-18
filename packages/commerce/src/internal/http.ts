import { CommerceError } from "../errors.ts";

export type Fetch = typeof globalThis.fetch;

export interface HttpOptions {
  /** Custom fetch (tests, BFF routing, edge runtimes). Defaults to `globalThis.fetch`. */
  fetch?: Fetch;
}

export interface RequestJsonInit {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
  /** Redirect handling (e.g. `"error"` on credential-bearing auth requests). */
  redirect?: RequestRedirect;
  /** Safe operation label for error messages (never exposes raw credential-bearing URLs). */
  label?: string;
}

/** Linear trailing-slash trimmer (avoids polynomial `/\/+$/` regex backtracking). */
export function trimTrailingSlashes(s: string): string {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 47 /* '/' */) end--;
  return end === s.length ? s : s.slice(0, end);
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * Validates and normalizes an adapter backend base URL.
 * Rejects plaintext `http:` unless `allowInsecureLocalhost` is enabled on a loopback host.
 */
export function normalizeBaseUrl(
  raw: string,
  options: { allowInsecureLocalhost?: boolean } = {},
): string {
  const trimmed = trimTrailingSlashes(raw.trim());
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CommerceError("invalid-input", "Invalid backend base URL");
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new CommerceError(
      "invalid-input",
      "Backend base URL must not include credentials or query",
    );
  }
  if (parsed.protocol !== "https:") {
    const allowedLocal =
      options.allowInsecureLocalhost === true &&
      parsed.protocol === "http:" &&
      LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
    if (!allowedLocal) {
      throw new CommerceError("invalid-input", "Backend base URL must use https:");
    }
  }
  return trimTrailingSlashes(parsed.toString());
}

/** Validates and normalizes a Shopify store domain (host[:port], no userinfo/path/query). */
export function normalizeStoreDomain(raw: string): string {
  const trimmed = trimTrailingSlashes(raw.trim());
  if (!trimmed) throw new CommerceError("invalid-input", "Shopify storeDomain must not be empty");
  let parsed: URL;
  try {
    parsed = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
  } catch {
    throw new CommerceError("invalid-input", "Invalid Shopify storeDomain");
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    (parsed.pathname !== "/" && parsed.pathname !== "")
  ) {
    throw new CommerceError("invalid-input", "Invalid Shopify storeDomain");
  }
  return parsed.host;
}

/** Clamps a pagination limit to `[1, max]`, safely handling `undefined`, `NaN`, and `<= 0`. */
export function clampPageSize(first: number | undefined, fallback: number, max = 250): number {
  const n = first ?? fallback;
  if (!Number.isFinite(n)) return Math.max(1, Math.min(max, Math.trunc(fallback)));
  return Math.max(1, Math.min(max, Math.trunc(n)));
}

/** Strips query parameters and credentials from a URL for safe error messages. */
export function sanitizeUrlForError(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    const q = url.indexOf("?");
    return q >= 0 ? url.slice(0, q) : url;
  }
}

/** Map an HTTP status to a normalized error code. */
export function statusToCode(status: number): string {
  if (status === 401 || status === 403) return "unauthenticated";
  if (status === 404) return "not-found";
  if (status === 409) return "conflict";
  if (status === 429) return "throttled";
  if (status === 400 || status === 422) return "invalid-input";
  if (status >= 500) return "transport";
  return "engine";
}

const isAbortError = (cause: unknown, signal?: AbortSignal): boolean =>
  signal?.aborted === true || (cause as Error)?.name === "AbortError";

/**
 * `fetch` + JSON with normalized errors. Network failures and non-2xx
 * responses become `CommerceError`s; the parsed body is attached as `cause`.
 */
export async function requestJson<T>(
  fetchFn: Fetch | undefined,
  url: string,
  init: RequestJsonInit = {},
): Promise<{ data: T; response: Response }> {
  const f = fetchFn ?? globalThis.fetch;
  const target = init.label ?? sanitizeUrlForError(url);
  const headers: Record<string, string> = {};
  const seen = new Set<string>();
  for (const [k, v] of Object.entries(init.headers ?? {})) {
    headers[k] = v;
    seen.add(k.toLowerCase());
  }
  if (!seen.has("accept")) headers.accept = "application/json";
  let body: string | undefined;
  if (init.body !== undefined) {
    if (!seen.has("content-type")) headers["content-type"] = "application/json";
    body = JSON.stringify(init.body);
  }
  let response: Response;
  let text: string;
  try {
    response = await f(url, {
      method: init.method ?? (body ? "POST" : "GET"),
      headers,
      body,
      signal: init.signal,
      ...(init.redirect ? { redirect: init.redirect } : {}),
    });
    text = await response.text();
  } catch (cause) {
    if (isAbortError(cause, init.signal)) throw cause;
    throw new CommerceError("transport", `Request to ${target} failed`, { cause, retryable: true });
  }
  let data: any;
  let parseError: unknown;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (err) {
      parseError = err;
    }
  }
  if (!response.ok) {
    const message =
      data?.message ?? data?.errors?.[0]?.message ?? `HTTP ${response.status} from ${target}`;
    throw new CommerceError(statusToCode(response.status), String(message), {
      engineCode: data?.type ?? data?.code ?? String(response.status),
      cause: data ?? text,
    });
  }
  if (parseError !== undefined) {
    throw new CommerceError(
      "transport",
      `Invalid JSON from ${target} (status ${response.status})`,
      {
        cause: parseError,
      },
    );
  }
  return { data: data as T, response };
}
