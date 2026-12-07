import type { NextFunction, Request, Response } from "express"
import { AppError } from "../lib/errors.js"

/** Rejects operator injection: any object key starting with "$" or containing "." in body or query. */
function check(v: unknown, depth = 0): boolean {
  if (depth > 20) return false
  if (Array.isArray(v)) return v.every((x) => check(x, depth + 1))
  if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if (k.startsWith("$") || k.includes(".") || k === "__proto__" || k === "constructor" || k === "prototype") return false
      if (!check(x, depth + 1)) return false
    }
  }
  return true
}

export function rejectOperatorInjection(req: Request, _res: Response, next: NextFunction) {
  // Query values are flattened strings unless someone sends a[$ne]=x; those are rejected here.
  if (!check(req.query) || !check(req.body)) throw new AppError("BAD_REQUEST", "Invalid characters in request")
  next()
}
