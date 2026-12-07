import { Router, type NextFunction, type Request, type Response } from "express"
import multer from "multer"
import { z } from "zod"
import { env } from "../config/env.js"
import { AppError, notFound } from "../lib/errors.js"
import { created, ok } from "../lib/http.js"
import { paginate } from "../lib/query.js"
import { zPhone } from "../lib/validators.js"
import { authenticate } from "../middleware/auth.js"
import { ctxOf } from "../middleware/context.js"
import { validateBody } from "../middleware/validate.js"
import { cachePublic } from "../middleware/response-cache.js"
import { uploadLimiter } from "../middleware/rate-limit.js"
import { appendAudit } from "../modules/audit/audit.model.js"
import { userDTO } from "../modules/auth/auth.service.js"
import { verifyAccess } from "../modules/auth/tokens.js"
import { Category } from "../modules/catalog/catalog.models.js"
import { esewaFailure, esewaReturn, khaltiReturn, startGateway } from "../modules/finance/payments.service.js"
import { FileObject } from "../modules/files/file.model.js"
import { PURPOSES, storeUpload, toFileRef } from "../modules/files/files.service.js"
import { User } from "../modules/identity/models.js"
import { Notification } from "../modules/notifications/notification.model.js"
import { logger } from "../lib/logger.js"

/** Any authenticated portal (portal is taken from the token's audience, then fully re-validated). */
export const anyPortal = (req: Request, res: Response, next: NextFunction) => {
  const h = req.get("authorization")
  if (!h?.startsWith("Bearer ")) throw new AppError("UNAUTHORIZED", "Authentication required")
  return authenticate(verifyAccess(h.slice(7)).portal)(req, res, next)
}

/* ------------------------------- Uploads ------------------------------- */
export const uploadsRouter = Router()
// Memory ceiling per request: 5 × 10 MB (per-purpose limits are stricter). Larger files belong in direct-to-S3 uploads.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 5, fields: 10, fieldSize: 1024 } })
uploadsRouter.post("/", uploadLimiter, anyPortal, upload.array("files", 5), async (req, res) => {
  const ctx = ctxOf(req)
  const purpose = String(req.body?.purpose ?? req.query.purpose ?? "")
  if (!Object.hasOwn(PURPOSES, purpose)) throw new AppError("VALIDATION_ERROR", "Unknown upload purpose", [{ field: "purpose", message: "Invalid" }])
  // Only sellers upload product images/import files; licenses are org-scoped for sellers/buyers.
  if ((purpose === "product_image" || purpose === "import") && ctx.portal !== "seller") throw new AppError("FORBIDDEN", "Not allowed for your account")
  if (purpose === "banner" && (ctx.portal !== "admin" || !ctx.permissions.has("promotions:manage"))) throw new AppError("FORBIDDEN", "Not allowed for your account")
  const files = (req.files as Express.Multer.File[] | undefined) ?? (req.file ? [req.file] : [])
  if (!files.length) throw new AppError("VALIDATION_ERROR", "No file uploaded", [{ field: "files", message: "Required" }])
  const docs = []
  for (const f of files) docs.push(await storeUpload(ctx, purpose, f))
  const refs = await Promise.all(docs.map((d) => toFileRef(d as never)))
  created(res, refs.length === 1 && !req.query.multi ? refs[0] : refs)
})
/** Fresh signed URL for a file the caller may access (own org, shared with org, or admin with documents:view). */
uploadsRouter.get("/:id", anyPortal, async (req, res) => {
  const ctx = ctxOf(req)
  const f = await FileObject.findById(String(req.params.id)).select("+key").lean()
  if (!f) throw notFound("File")
  const allowed = f.visibility === "public" || (ctx.orgId && (String(f.orgId) === ctx.orgId || (f.sharedWithOrgIds ?? []).map(String).includes(ctx.orgId))) || String(f.uploadedBy) === ctx.userId || (ctx.portal === "admin" && ctx.permissions.has("documents:view"))
  if (!allowed) throw notFound("File")
  if (ctx.portal === "admin" && f.visibility === "private") await appendAudit({ actor: { id: ctx.userId, name: ctx.name, type: "admin" }, action: "document.viewed", entity: { type: "file", id: String(f._id), label: f.name }, ip: ctx.ip })
  ok(res, await toFileRef(f as never))
})

/* ------------------------------- Notifications ------------------------------- */
export const notificationsRouter = Router()
notificationsRouter.use(anyPortal)
notificationsRouter.get("/", async (req, res) => { const { items, meta } = await paginate(Notification, req.query as Record<string, unknown>, { filters: { read: { path: "read", type: "bool" }, type: { path: "type" } }, sort: { createdAt: "createdAt" }, defaultSort: "-createdAt" }, { userId: ctxOf(req).userId }); ok(res, items, meta) })
notificationsRouter.get("/unread-count", async (req, res) => ok(res, { count: await Notification.countDocuments({ userId: ctxOf(req).userId, read: false }) }))
notificationsRouter.post("/read-all", async (req, res) => { const r = await Notification.updateMany({ userId: ctxOf(req).userId, read: false }, { read: true }); ok(res, { updated: r.modifiedCount }) })
notificationsRouter.post("/:id/read", async (req, res) => { const n = await Notification.findOneAndUpdate({ _id: String(req.params.id), userId: ctxOf(req).userId }, { read: true }, { new: true }); if (!n) throw notFound("Notification"); ok(res, n) })

/* ------------------------------- Me ------------------------------- */
export const meRouter = Router()
meRouter.use(anyPortal)
meRouter.get("/", async (req, res) => { const u = await User.findById(ctxOf(req).userId); if (!u) throw notFound("User"); ok(res, await userDTO(u, ctxOf(req).portal)) })
meRouter.patch("/", validateBody(z.object({ name: z.string().trim().min(2).max(120).optional(), phone: zPhone.optional(), avatarFileId: z.string().optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  const u = await User.findById(ctx.userId)
  if (!u) throw notFound("User")
  if (req.body.phone && req.body.phone !== u.phone) { u.phone = req.body.phone; u.phoneVerified = false }
  if (req.body.name) u.name = req.body.name
  await u.save()
  const { invalidatePrincipal } = await import("../middleware/auth.js")
  await invalidatePrincipal(ctx.userId)
  ok(res, await userDTO(u, ctx.portal))
})
const prefs = z.record(z.object({ email: z.boolean(), sms: z.boolean(), inApp: z.boolean() }).partial())
meRouter.get("/notification-preferences", async (req, res) => { const u = await User.findById(ctxOf(req).userId).select("notificationPrefs").lean(); ok(res, u?.notificationPrefs ?? {}) })
meRouter.put("/notification-preferences", validateBody(prefs), async (req, res) => { await User.updateOne({ _id: ctxOf(req).userId }, { notificationPrefs: req.body }); ok(res, req.body) })

/* ------------------------------- Catalog (shared) ------------------------------- */
export const catalogRouter = Router()
catalogRouter.get("/categories", cachePublic(300), async (_req, res) => { const cats = await Category.find({ active: true }).sort({ position: 1, name: 1 }).lean(); ok(res, cats.map((c) => ({ id: String(c._id), slug: c.slug, name: c.name, parentId: c.parentId ? String(c.parentId) : undefined, kind: c.kind }))) })

/* ------------------------------- Payment gateway hand-off & returns (public; verified server-side) ------------------------------- */
export const paymentsRouter = Router()
const fail = (res: Response, e: unknown) => { logger.warn({ err: e }, "payment return failed"); res.redirect(303, `${env.BUYER_APP_URL}/account/orders?payment=error`) }
paymentsRouter.get("/:provider/start/:token", async (req, res) => {
  const provider = z.enum(["esewa", "khalti"]).parse(req.params.provider)
  const token = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/).parse(req.params.token)
  try {
    const out = await startGateway(provider, token)
    res.setHeader("Cache-Control", "no-store")
    if (out.html) { res.setHeader("Content-Security-Policy", "default-src 'none'; form-action https:; script-src 'unsafe-inline'"); return res.type("html").send(out.html) }
    res.redirect(303, out.redirect!)
  } catch (e) { fail(res, e) }
})
paymentsRouter.get("/return/esewa", async (req, res) => { try { res.redirect(303, await esewaReturn(typeof req.query.data === "string" ? req.query.data : undefined)) } catch (e) { fail(res, e) } })
paymentsRouter.get("/return/esewa/failure", async (req, res) => { try { res.redirect(303, await esewaFailure(typeof req.query.ref === "string" ? req.query.ref : undefined)) } catch (e) { fail(res, e) } })
paymentsRouter.get("/return/khalti", async (req, res) => { try { res.redirect(303, await khaltiReturn(req.query as { pidx?: string; purchase_order_id?: string })) } catch (e) { fail(res, e) } })
