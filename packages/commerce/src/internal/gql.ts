import { CommerceError } from "../errors.ts";
import { requestJson, sanitizeUrlForError, type Fetch } from "./http.ts";

export interface GraphQLErrorShape {
  message: string;
  extensions?: { code?: string; [key: string]: unknown };
  path?: (string | number)[];
}

export interface GqlRequest {
  url: string;
  query: string;
  variables?: Record<string, unknown>;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  fetch?: Fetch;
  label?: string;
}

const GQL_CODES: Record<string, string> = {
  THROTTLED: "throttled",
  UNAUTHENTICATED: "unauthenticated",
  ACCESS_DENIED: "unauthenticated",
  FORBIDDEN: "unauthenticated",
  NOT_FOUND: "not-found",
  BAD_USER_INPUT: "invalid-input",
  GRAPHQL_VALIDATION_FAILED: "invalid-input",
};

/**
 * Minimal GraphQL POST. Non-empty top-level `errors[]` become `CommerceError`s
 * (`transport` unless an error code maps). Avoids a `graphql` peer dependency.
 */
export async function gql<T>(req: GqlRequest): Promise<{ data: T; response: Response }> {
  const target = req.label ?? sanitizeUrlForError(req.url);
  const { data: body, response } = await requestJson<{ data?: T; errors?: GraphQLErrorShape[] }>(
    req.fetch,
    req.url,
    {
      method: "POST",
      headers: req.headers,
      body: { query: req.query, variables: req.variables },
      signal: req.signal,
      label: target,
    },
  );
  const errors = body?.errors;
  if (errors?.length) {
    const primary =
      errors.find(e => e.extensions?.code === "THROTTLED") ??
      errors.find(
        e => typeof e.extensions?.code === "string" && Object.hasOwn(GQL_CODES, e.extensions.code),
      ) ??
      errors[0]!;
    const engineCode = primary.extensions?.code;
    const code =
      typeof engineCode === "string" && Object.hasOwn(GQL_CODES, engineCode)
        ? GQL_CODES[engineCode]!
        : "transport";
    throw new CommerceError(code, errors.map(e => e.message).join("; "), {
      engineCode,
      cause: errors,
    });
  }
  if (body?.data == null)
    throw new CommerceError("transport", `Empty GraphQL response from ${target}`);
  return { data: body.data, response };
}
