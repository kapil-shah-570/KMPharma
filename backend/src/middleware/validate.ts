import type { NextFunction, Request, Response } from "express"
import type { ZodTypeAny, z } from "zod"
import { ZodError } from "zod"
import { AppError } from "../lib/errors.js"

export const zodDetails = (e: ZodError) => e.issues.map((i) => ({ field: i.path.join("."), message: i.message }))

/** Validates and replaces req.body (strips unknown keys). Body is the only client input trusted after parse. */
export const validateBody = (schema: ZodTypeAny) => (req: Request, _res: Response, next: NextFunction) => {
  const r = schema.safeParse(req.body ?? {})
  if (!r.success) throw new AppError("VALIDATION_ERROR", "Please correct the highlighted fields", zodDetails(r.error))
  req.body = r.data
  next()
}

export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.output<S> {
  const r = schema.safeParse(data)
  if (!r.success) throw new AppError("VALIDATION_ERROR", "Invalid request", zodDetails(r.error))
  return r.data
}
