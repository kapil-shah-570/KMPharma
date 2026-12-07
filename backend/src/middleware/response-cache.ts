import type { NextFunction, Request, Response } from "express"
import { sha256 } from "../lib/crypto.js"
import { logger } from "../lib/logger.js"
import { redis } from "../lib/redis.js"

/**
 * Redis cache for PUBLIC catalogue reads (home, categories, search, suggestions, product and supplier pages).
 *
 * Safety rules:
 *  - Only anonymous GETs are cached. Any request with an Authorization header bypasses the cache, because signed-in
 *    buyers see eligibility-dependent prices, stock and favourites.
 *  - Only 200 JSON responses are stored, for a short TTL.
 *  - Keys include a catalogue version; bumpCatalogVersion() (called on product/category/promotion/seller changes)
 *    makes every cached page stale at once, so edits show up immediately instead of after the TTL.
 */
const VERSION_KEY = "cache:catalog:v"
/** Cache-flooding guard: odd URLs (many/long params) and very large bodies are served live, never stored. */
const MAX_QUERY_LENGTH = 400, MAX_PARAMS = 15, MAX_BODY_BYTES = 512 * 1024

export async function bumpCatalogVersion() {
  await redis.incr(VERSION_KEY).catch((e) => logger.warn({ err: e }, "cache version bump failed"))
}

export function cachePublic(ttlSeconds = 60) {
  return async (req: Request, res: Response, next: NextFunction) => {
    res.vary("Authorization") // shared caches must never serve this anonymous page to a signed-in buyer
    if (req.method !== "GET" || req.get("authorization")) return next()
    const qs = req.originalUrl.split("?")[1] ?? ""
    if (qs.length > MAX_QUERY_LENGTH || Object.keys(req.query).length > MAX_PARAMS) return next()
    let key: string
    try {
      const v = (await redis.get(VERSION_KEY)) ?? "0"
      key = `cache:pub:${v}:${sha256(req.originalUrl)}`
      const hit = await redis.get(key)
      if (hit) {
        res.setHeader("X-Cache", "HIT")
        res.setHeader("Cache-Control", `public, max-age=${Math.min(ttlSeconds, 30)}`)
        res.type("application/json").send(hit)
        return
      }
    } catch (e) {
      logger.warn({ err: e }, "response cache read failed")
      return next() // Redis trouble must never break reads
    }
    res.setHeader("X-Cache", "MISS")
    const json = res.json.bind(res)
    res.json = (body: unknown) => {
      const text = res.statusCode === 200 ? JSON.stringify(body) : ""
      if (text && text.length <= MAX_BODY_BYTES) void redis.set(key, text, "EX", ttlSeconds).catch(() => undefined)
      res.setHeader("Cache-Control", `public, max-age=${Math.min(ttlSeconds, 30)}`)
      return json(body)
    }
    next()
  }
}

/** After any successful write (POST/PUT/PATCH/DELETE) on a catalogue-affecting router, invalidate public pages. */
export function bumpOnWrite(req: Request, res: Response, next: NextFunction) {
  if (req.method !== "GET" && req.method !== "HEAD") res.on("finish", () => { if (res.statusCode < 400) void bumpCatalogVersion() })
  next()
}
