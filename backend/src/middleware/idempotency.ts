import type { NextFunction, Request, Response } from "express"
import { sha256 } from "../lib/crypto.js"
import { AppError } from "../lib/errors.js"
import { redis } from "../lib/redis.js"

/**
 * Idempotency for critical POSTs (checkout, payments, refunds, payouts).
 * Same key + same body → replays the first response; same key + different body → 409.
 * Keys are scoped per user and kept 24h.
 */
export function idempotent(required = false) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const key = req.get("idempotency-key")
    if (!key) {
      if (required) throw new AppError("BAD_REQUEST", "Idempotency-Key header is required")
      return next()
    }
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(key)) throw new AppError("BAD_REQUEST", "Invalid Idempotency-Key")
    const scope = `${req.ctx?.userId ?? "anon"}:${req.method}:${req.baseUrl}${req.path}:${key}`
    const rkey = `idem:${sha256(scope)}`
    const fingerprint = sha256(JSON.stringify(req.body ?? {}))
    const locked = await redis.set(rkey, JSON.stringify({ state: "processing", fingerprint }), "EX", 86400, "NX")
    if (!locked) {
      const prev = JSON.parse((await redis.get(rkey)) ?? "{}") as { state: string; fingerprint: string; status?: number; body?: unknown }
      if (prev.fingerprint !== fingerprint) throw new AppError("IDEMPOTENCY_CONFLICT", "Idempotency-Key reused with a different request")
      if (prev.state === "processing") throw new AppError("CONFLICT", "This request is already being processed")
      return res.status(prev.status ?? 200).json(prev.body)
    }
    const json = res.json.bind(res)
    res.json = (body: unknown) => {
      const status = res.statusCode
      if (status < 500) void redis.set(rkey, JSON.stringify({ state: "done", fingerprint, status, body }), "EX", 86400)
      else void redis.del(rkey)
      return json(body)
    }
    next()
  }
}
