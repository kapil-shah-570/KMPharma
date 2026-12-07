export type ErrorCode =
  | "VALIDATION_ERROR" | "UNAUTHORIZED" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "RATE_LIMITED"
  | "SESSION_EXPIRED" | "STEP_UP_REQUIRED" | "STEP_UP_INVALID" | "MFA_ENROLMENT_REQUIRED"
  | "ORG_SUSPENDED" | "ORG_PENDING_APPROVAL" | "ADMIN_SUSPENDED" | "ACCOUNT_LOCKED"
  | "INSUFFICIENT_STOCK" | "PRICE_CHANGED" | "NOT_ELIGIBLE" | "INVALID_STATE" | "IDEMPOTENCY_CONFLICT"
  | "PAYMENT_FAILED" | "INTERNAL_ERROR" | "BAD_REQUEST" | "MAINTENANCE"

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 422, BAD_REQUEST: 400, UNAUTHORIZED: 401, SESSION_EXPIRED: 401, FORBIDDEN: 403,
  STEP_UP_REQUIRED: 403, STEP_UP_INVALID: 403, MFA_ENROLMENT_REQUIRED: 403, ORG_SUSPENDED: 403,
  ORG_PENDING_APPROVAL: 403, ADMIN_SUSPENDED: 403, NOT_ELIGIBLE: 403, ACCOUNT_LOCKED: 423, NOT_FOUND: 404,
  CONFLICT: 409, INSUFFICIENT_STOCK: 409, PRICE_CHANGED: 409, INVALID_STATE: 409, IDEMPOTENCY_CONFLICT: 409,
  PAYMENT_FAILED: 402, RATE_LIMITED: 429, MAINTENANCE: 503, INTERNAL_ERROR: 500,
}

export class AppError extends Error {
  readonly status: number
  constructor(readonly code: ErrorCode, message: string, readonly details?: { field?: string; message: string }[]) {
    super(message)
    this.status = STATUS[code]
  }
}

export const notFound = (what = "Resource") => new AppError("NOT_FOUND", `${what} not found`)
export const forbidden = (msg = "You do not have permission to perform this action") => new AppError("FORBIDDEN", msg)
export const invalidState = (msg: string) => new AppError("INVALID_STATE", msg)
export const badRequest = (msg: string, details?: AppError["details"]) => new AppError("BAD_REQUEST", msg, details)
