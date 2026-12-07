import { AxiosError } from "axios"
import type { ApiErrorBody } from "@/types/api"

export class ApiError extends Error {
  status: number
  code: string
  details?: { field?: string; message: string }[]

  constructor(status: number, code: string, message: string, details?: ApiError["details"]) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err
  if (err instanceof AxiosError) {
    const body = err.response?.data as ApiErrorBody | undefined
    if (body?.error) {
      return new ApiError(err.response?.status ?? 0, body.error.code, body.error.message, body.error.details)
    }
    if (!err.response) return new ApiError(0, "NETWORK_ERROR", "Unable to reach the server. Check your connection.")
    return new ApiError(err.response.status, "HTTP_ERROR", err.message)
  }
  return new ApiError(0, "UNKNOWN", err instanceof Error ? err.message : "Something went wrong")
}

export function errorMessage(err: unknown): string {
  return toApiError(err).message
}
