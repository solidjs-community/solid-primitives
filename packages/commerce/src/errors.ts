import type { CartResult, ID } from "./types.ts";

export type CommerceErrorCode =
  | "not-found"
  | "cart-gone"
  | "conflict"
  | "unauthenticated"
  | "invalid-input"
  | "out-of-stock"
  | "throttled"
  | "unsupported"
  | "disposed"
  | "transport"
  | "engine"
  | (string & {});

export interface CommerceErrorInit {
  field?: string;
  lineId?: ID;
  engineCode?: string;
  retryable?: boolean;
  /** The engine applied part of the mutation; adopt this result instead of reverting. */
  partial?: CartResult;
  cause?: unknown;
}

/** Normalized adapter failure. Non-fatal engine notices are `CartWarning`s, not errors. */
export class CommerceError extends Error {
  readonly code: CommerceErrorCode;
  readonly field?: string;
  readonly lineId?: ID;
  readonly engineCode?: string;
  readonly retryable: boolean;
  readonly partial?: CartResult;

  constructor(code: CommerceErrorCode, message: string, init: CommerceErrorInit = {}) {
    super(message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "CommerceError";
    this.code = code;
    this.field = init.field;
    this.lineId = init.lineId;
    this.engineCode = init.engineCode;
    this.retryable = init.retryable ?? (code === "throttled" || code === "transport");
    this.partial = init.partial;
  }
}

export const isCommerceError = (e: unknown, code?: CommerceErrorCode): e is CommerceError =>
  e instanceof CommerceError && (code === undefined || e.code === code);
