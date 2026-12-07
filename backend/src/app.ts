import cookieParser from "cookie-parser"
import cors from "cors"
import express, { type NextFunction, type Request, type Response } from "express"
import helmet from "helmet"
import { localFilesRouter } from "./modules/files/local-files.routes.js"
import mongoose from "mongoose"
import { pinoHttp } from "pino-http"
import swaggerUi from "swagger-ui-express"
import { corsOrigins, env, isProd, isTest } from "./config/env.js"
import { openApiDocument } from "./docs/openapi.js"
import { randomToken } from "./lib/crypto.js"
import { logger } from "./lib/logger.js"
import { redis } from "./lib/redis.js"
import { compress } from "./middleware/compress.js"
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js"
import { apiLimiter } from "./middleware/rate-limit.js"
import { rejectOperatorInjection } from "./middleware/sanitize.js"
import { authRouter } from "./modules/auth/auth.routes.js"
import { verifyAccess } from "./modules/auth/tokens.js"
import { getSettings } from "./modules/settings/settings.model.js"
import { adminRouter } from "./routes/admin.routes.js"
import { buyerRouter } from "./routes/buyer.routes.js"
import { catalogRouter, meRouter, notificationsRouter, paymentsRouter, uploadsRouter } from "./routes/common.routes.js"
import { companyRouter, sellerOrgRouter } from "./routes/company.routes.js"
import { marketplaceRouter } from "./routes/marketplace.routes.js"

/** Maintenance mode: blocks everything except health, auth and (optionally) admins. */
async function maintenance(req: Request, res: Response, next: NextFunction) {
  if (req.path.startsWith("/auth") || req.path.startsWith("/payments/return")) return next()
  const s = await getSettings()
  if (!s.maintenance?.enabled) return next()
  if (s.maintenance.allowAdmins) {
    const h = req.get("authorization")
    try { if (h?.startsWith("Bearer ") && verifyAccess(h.slice(7)).portal === "admin") return next() } catch { /* fall through */ }
  }
  res.setHeader("Retry-After", "600")
  res.status(503).json({ success: false, error: { code: "MAINTENANCE", message: s.maintenance.message ?? "The platform is under maintenance. Please try again shortly." } })
}

export function createApp() {
  const app = express()
  app.disable("x-powered-by")
  app.set("trust proxy", env.TRUST_PROXY)
  app.set("query parser", "extended")

  // Authenticated API responses are private: never stored by browsers (back button on a shared PC) or proxies.
  app.use((req: Request, res: Response, next: NextFunction) => { if (req.get("authorization")) res.setHeader("Cache-Control", "private, no-store"); next() })
  app.use(pinoHttp({
    logger, genReqId: (req, res) => { const id = (req.headers["x-request-id"] as string) || randomToken(9); res.setHeader("X-Request-Id", id); return id },
    autoLogging: !isTest, customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info"),
    // Query strings (OAuth codes, search terms) are dropped and payment hand-off tokens masked before logging.
    serializers: { req: (r) => ({ id: r.id, method: r.method, url: String(r.url ?? "").split("?")[0].replace(/\/start\/[^/]+/, "/start/***") }), res: (r) => ({ statusCode: r.statusCode }) },
  }))
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, crossOriginResourcePolicy: { policy: "same-site" }, hsts: isProd ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false }))
  app.use(cors({ origin: (origin, cb) => cb(null, !origin || corsOrigins.includes(origin)), credentials: true, allowedHeaders: ["Content-Type", "Authorization", "X-Client-App", "X-Step-Up-Token", "Idempotency-Key", "X-Request-Id"], exposedHeaders: ["X-Request-Id", "Content-Disposition", "RateLimit", "RateLimit-Policy", "Retry-After"], maxAge: 600 }))
  // Brotli/gzip for API responses (built-in zlib).
  app.use(compress)
  app.use(cookieParser())
  app.use(express.json({ limit: "1mb" }))
  app.use(express.urlencoded({ extended: false, limit: "100kb" }))

  app.get("/health", (_req, res) => res.json({ status: "ok" }))
  app.get("/ready", async (_req, res) => {
    const mongoOk = mongoose.connection.readyState === 1
    const redisOk = await redis.ping().then((r) => r === "PONG").catch(() => false)
    res.status(mongoOk && redisOk ? 200 : 503).json({ status: mongoOk && redisOk ? "ready" : "degraded", mongo: mongoOk, redis: redisOk })
  })
  if (!isProd) {
    app.get("/docs.json", (_req, res) => res.json(openApiDocument))
    app.use("/docs", (_req: Request, res: Response, next: NextFunction) => { res.removeHeader("Content-Security-Policy"); next() }, swaggerUi.serve, swaggerUi.setup(openApiDocument, { customSiteTitle: "KM Pharma API" }))
  }

  // Locally stored uploads (only active with the local-disk storage driver).
  app.use("/files", localFilesRouter)

  const api = express.Router()
  api.use(apiLimiter)
  api.use(rejectOperatorInjection)
  api.use(maintenance)
  api.use("/auth", authRouter)
  api.use("/payments", paymentsRouter)
  api.use("/marketplace", marketplaceRouter)
  api.use("/catalog", catalogRouter)
  api.use("/uploads", uploadsRouter)
  api.use("/notifications", notificationsRouter)
  api.use("/me", meRouter)
  api.use("/buyer", buyerRouter)
  api.use("/company", companyRouter)
  api.use("/organization", sellerOrgRouter)
  api.use("/admin", adminRouter)
  app.use(env.API_PREFIX, api)

  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}
