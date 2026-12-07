import type { NextFunction, Request, RequestHandler, Response } from "express"

export interface Meta { page: number; limit: number; total: number; totalPages: number }

export const ok = <T>(res: Response, data: T, meta?: Meta, status = 200) =>
  res.status(status).json({ success: true, data: toJSON(data), ...(meta ? { meta } : {}) })

export const created = <T>(res: Response, data: T) => ok(res, data, undefined, 201)

/** Serialize mongoose docs (including nested arrays) through their toJSON transform. */
function toJSON(v: unknown): unknown {
  if (v === null || v === undefined) return v
  if (Array.isArray(v)) return v.map(toJSON)
  const anyV = v as { toJSON?: () => unknown; constructor?: { name?: string } }
  if (typeof anyV.toJSON === "function" && !(v instanceof Date)) return anyV.toJSON()
  if (typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, toJSON(x)]))
  }
  return v
}

/** Express 5 propagates async errors, but this keeps typing tidy for handlers. */
export const h = (fn: (req: Request, res: Response, next: NextFunction) => unknown): RequestHandler => (req, res, next) => fn(req, res, next) as void
