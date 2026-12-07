import type { NextFunction, Request, Response } from "express"
import mongoose from "mongoose"
import { ZodError } from "zod"
import { isProd } from "../config/env.js"
import { AppError } from "../lib/errors.js"
import { logger } from "../lib/logger.js"
import { zodDetails } from "./validate.js"

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ success: false, error: { code: "NOT_FOUND", message: `Route ${req.method} ${req.path} not found` } })
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  void _next
  if (err instanceof AppError) {
    return res.status(err.status).json({ success: false, error: { code: err.code, message: err.message, details: err.details } })
  }
  if (err instanceof ZodError) {
    return res.status(422).json({ success: false, error: { code: "VALIDATION_ERROR", message: "Invalid request", details: zodDetails(err) } })
  }
  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }))
    return res.status(422).json({ success: false, error: { code: "VALIDATION_ERROR", message: "Invalid data", details } })
  }
  if (err instanceof mongoose.Error.CastError) {
    return res.status(400).json({ success: false, error: { code: "BAD_REQUEST", message: `Invalid ${err.path}` } })
  }
  const e = err as { code?: number; keyValue?: Record<string, unknown>; type?: string; status?: number }
  if (e?.code === 11000) {
    const field = Object.keys(e.keyValue ?? {})[0]
    return res.status(409).json({ success: false, error: { code: "CONFLICT", message: `${field ?? "Value"} already exists`, details: field ? [{ field, message: "Already exists" }] : undefined } })
  }
  if (e?.type === "entity.too.large") return res.status(413).json({ success: false, error: { code: "BAD_REQUEST", message: "Request too large" } })
  if (e?.type === "entity.parse.failed") return res.status(400).json({ success: false, error: { code: "BAD_REQUEST", message: "Malformed JSON" } })
  logger.error({ err, path: req.path, reqId: (req as { id?: unknown }).id }, "unhandled error")
  return res.status(500).json({ success: false, error: { code: "INTERNAL_ERROR", message: isProd ? "Something went wrong" : String((err as Error)?.message ?? err) } })
}
