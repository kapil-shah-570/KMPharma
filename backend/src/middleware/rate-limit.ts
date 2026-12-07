import rateLimit from "express-rate-limit"
import { RedisStore } from "rate-limit-redis"
import { isTest } from "../config/env.js"
import { redis } from "../lib/redis.js"

const store = (prefix: string) => (isTest ? undefined : new RedisStore({ prefix: `rl:${prefix}:`, sendCommand: (...args: string[]) => redis.call(args[0], ...args.slice(1)) as never }))
const handler = (_req: unknown, res: { status: (n: number) => { json: (b: unknown) => void } }) =>
  res.status(429).json({ success: false, error: { code: "RATE_LIMITED", message: "Too many requests. Please slow down." } })

export const apiLimiter = rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: "draft-7", legacyHeaders: false, store: store("api"), handler, skip: () => isTest })
/** Credential endpoints: per-IP brute-force protection (per-account lockout is in the auth service). */
export const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false, store: store("auth"), handler, skip: () => isTest })
export const otpLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false, store: store("otp"), handler, skip: () => isTest })

/** Uploads are memory-buffered and magic-byte sniffed: cap request rate per IP. */
export const uploadLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false, store: store("upload"), handler, skip: () => isTest })
