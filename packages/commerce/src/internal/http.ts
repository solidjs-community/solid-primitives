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
  const headers: Record<string, string> = { accept: "application/json", ...init.headers };
  let body: string | undefined;
  if (init.body !== undefined) {
    headers["content-type"] ??= "application/json";
    body = JSON.stringify(init.body);
  }
  let response: Response;
  try {
    response = await f(url, {
      method: init.method ?? (body ? "POST" : "GET"),
      headers,
      body,
      signal: init.signal,
    });
  } catch (cause) {
    if ((cause as Error)?.name === "AbortError") throw cause;
    throw new CommerceError("transport", `Request to ${url} failed`, { cause, retryable: true });
  }
  const text = await response.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch (cause) {
    throw new CommerceError("transport", `Invalid JSON from ${url} (status ${response.status})`, {
      cause,
    });
  }
  if (!response.ok) {
    const message =
      data?.message ?? data?.errors?.[0]?.message ?? `HTTP ${response.status} from ${url}`;
    throw new CommerceError(statusToCode(response.status), String(message), {
      engineCode: data?.type ?? data?.code ?? String(response.status),
      cause: data,
    });
  }
  return { data: data as T, response };
}
