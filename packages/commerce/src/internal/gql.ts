import { CommerceError } from "../errors.ts";
import { requestJson, type Fetch } from "./http.ts";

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
 * Minimal GraphQL POST. HTTP-200 responses with top-level `errors[]` and no
 * `data` become `CommerceError`s (`transport` unless the error code maps).
 * Avoids a `graphql` peer dependency.
 */
export async function gql<T>(req: GqlRequest): Promise<{ data: T; response: Response }> {
  const { data: body, response } = await requestJson<{ data?: T; errors?: GraphQLErrorShape[] }>(
    req.fetch,
    req.url,
    {
      method: "POST",
      headers: req.headers,
      body: { query: req.query, variables: req.variables },
      signal: req.signal,
    },
  );
  const errors = body?.errors;
  if (
    errors?.length &&
    (body?.data == null || errors.some(e => e.extensions?.code === "THROTTLED"))
  ) {
    const first = errors[0]!;
    const engineCode = first.extensions?.code;
    throw new CommerceError(
      (engineCode && GQL_CODES[engineCode]) || "transport",
      errors.map(e => e.message).join("; "),
      { engineCode, cause: errors },
    );
  }
  if (body?.data == null)
    throw new CommerceError("transport", `Empty GraphQL response from ${req.url}`);
  return { data: body.data, response };
}
