import ExcelJS from "exceljs"
import { Router } from "express"
import { z } from "zod"
import { AppError, invalidState, notFound } from "../../lib/errors.js"
import { created, ok } from "../../lib/http.js"
import { redis } from "../../lib/redis.js"
import { enqueue, registerInline } from "../../jobs/queues.js"
import { randomToken } from "../../lib/crypto.js"
import { toMinor } from "../../lib/money.js"
import { paginate } from "../../lib/query.js"
import { zId, zMoney } from "../../lib/validators.js"
import { requirePermission, requireVerifiedOrg } from "../../middleware/auth.js"
import { actorOf, ctxOf, type Ctx } from "../../middleware/context.js"
import { parse, validateBody } from "../../middleware/validate.js"
import { appendAudit } from "../audit/audit.model.js"
import { getObject } from "../../integrations/storage.js"
import { assertOwnFiles, fileRefs } from "../files/files.service.js"
import { FileObject } from "../files/file.model.js"
import { availableByProduct } from "../inventory/stock.service.js"
import { notifyAdmins } from "../notifications/notify.js"
import { PriceHistory } from "../pricing/pricing.models.js"
import { Category, Product, ProductChange } from "./catalog.models.js"

type P = InstanceType<typeof Product>

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").slice(0, 80)

const variant = z.object({ id: zId.optional(), name: z.string().trim().min(1).max(120), sku: z.string().trim().min(2).max(60), gtin: z.string().regex(/^(\d{8}|\d{12,14})?$/).optional(), packageSize: z.string().trim().min(1).max(60), strength: z.string().max(60).optional(), mrp: zMoney.optional(), wholesalePrice: zMoney, minOrderQty: z.number().int().min(1).default(1), maxOrderQty: z.number().int().min(1).optional(), status: z.enum(["active", "inactive"]).default("active") })
const productBase = z.object({
  name: z.string().trim().min(2).max(200), brandName: z.string().trim().min(1).max(120), genericName: z.string().trim().min(2).max(200), manufacturer: z.string().trim().min(2).max(200),
  description: z.string().max(5000).optional(), categoryId: zId,
  activeIngredients: z.array(z.object({ name: z.string().trim().min(1).max(120), strength: z.string().trim().min(1).max(60) })).min(1).max(20),
  strength: z.string().trim().min(1).max(60), dosageForm: z.string().trim().min(1).max(60), packageSize: z.string().trim().min(1).max(60), unit: z.string().trim().min(1).max(30),
  sku: z.string().trim().min(2).max(60).regex(/^[A-Za-z0-9._-]+$/), gtin: z.string().regex(/^(\d{8}|\d{12,14})?$/).optional(),
  imageIds: z.array(zId).max(10).default([]), documentIds: z.array(zId).max(10).default([]),
  registrationNumber: z.string().trim().max(60).optional(), regulatoryClass: z.string().max(60).optional(),
  storage: z.object({ condition: z.enum(["room_temperature", "cool", "refrigerated", "frozen"]), minTempC: z.number().optional(), maxTempC: z.number().optional(), notes: z.string().max(500).optional() }),
  prescriptionClass: z.enum(["otc", "prescription", "controlled", "narcotic"]),
  mrp: zMoney.optional(), wholesalePrice: zMoney,
  tax: z.object({ taxable: z.boolean(), rate: z.number().min(0).max(100), hsCode: z.string().max(20).optional(), inclusive: z.boolean() }),
  minOrderQty: z.number().int().min(1).default(1), maxOrderQty: z.number().int().min(1).optional(), lowStockThreshold: z.number().int().min(0).optional(),
  availability: z.enum(["in_stock", "out_of_stock", "made_to_order", "discontinued"]).default("in_stock"),
  variants: z.array(variant).max(50).default([]), returnPolicy: z.string().max(2000).optional(),
  submitForApproval: z.boolean().optional(), reason: z.string().max(500).optional(),
})
const check = <T extends z.ZodTypeAny>(s: T) => s.superRefine((v: Record<string, unknown> & { mrp?: number; wholesalePrice?: number; minOrderQty?: number; maxOrderQty?: number; variants?: { mrp?: number; wholesalePrice: number }[] }, c) => {
  if (v.mrp != null && v.wholesalePrice != null && v.wholesalePrice > v.mrp) c.addIssue({ code: "custom", path: ["wholesalePrice"], message: "Wholesale price cannot exceed MRP" })
  if (v.maxOrderQty != null && v.minOrderQty != null && v.maxOrderQty < v.minOrderQty) c.addIssue({ code: "custom", path: ["maxOrderQty"], message: "Must be ≥ minimum order quantity" })
  v.variants?.forEach((x, i) => { if (x.mrp != null && x.wholesalePrice > x.mrp) c.addIssue({ code: "custom", path: ["variants", i, "wholesalePrice"], message: "Cannot exceed MRP" }) })
})
const createSchema = check(productBase)
const updateSchema = check(productBase.partial())

/** Changing these on a live product sends it back to moderation. */
const REGULATED = ["name", "genericName", "activeIngredients", "strength", "dosageForm", "prescriptionClass", "registrationNumber", "manufacturer", "storage", "categoryId"]

/**
 * Category {id, name, slug} for product DTOs. Lookups requested in the same tick are batched into one query, so a
 * list of N products costs one category query (no N+1).
 */
type CatRef = { id: string; name: string; slug: string }
let catBatch: { ids: Set<string>; result: Promise<Map<string, CatRef>> } | null = null
function categoryRef(id: unknown): Promise<CatRef | undefined> {
  if (!catBatch) {
    const ids = new Set<string>()
    catBatch = {
      ids,
      result: Promise.resolve().then(async () => {
        catBatch = null
        const cats = await Category.find({ _id: { $in: [...ids] } }).select("name slug").lean()
        return new Map(cats.map((c) => [String(c._id), { id: String(c._id), name: c.name, slug: c.slug }]))
      }),
    }
  }
  catBatch.ids.add(String(id))
  return catBatch.result.then((m) => m.get(String(id)))
}

export async function productDTO(p: P, opts: { stock?: Map<string, number> } = {}) {
  const category = categoryRef(p.categoryId) // queued before any await so list calls share one query
  const files = await fileRefs([...p.imageIds, ...(p.documentIds ?? [])])
  const j = p.toJSON() as Record<string, unknown>
  return { ...j, category: (await category) ?? { id: String(p.categoryId), name: "Uncategorized", slug: "" }, images: p.imageIds.map((id) => files.get(String(id))).filter(Boolean), documents: (p.documentIds ?? []).map((id) => files.get(String(id))).filter(Boolean), stock: opts.stock ? { available: opts.stock.get(String(p._id)) ?? 0 } : undefined }
}

async function assertCategory(id: string) {
  if (!(await Category.exists({ _id: id, active: true }))) throw new AppError("VALIDATION_ERROR", "Select a valid category", [{ field: "categoryId", message: "Invalid category" }])
}

async function uniqueSlug(name: string, strength: string, id?: unknown) {
  const base = slugify(`${name} ${strength}`) || "product"
  let slug = base
  for (let i = 2; await Product.exists({ slug, ...(id ? { _id: { $ne: id } } : {}) }); i++) slug = `${base}-${i}`
  return slug
}

const diff = (before: Record<string, unknown>, after: Record<string, unknown>) =>
  Object.keys(after).filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)).map((k) => ({ field: k, from: before[k], to: after[k] }))

export async function createProduct(ctx: Ctx, body: z.infer<typeof createSchema>) {
  await assertCategory(body.categoryId)
  await assertOwnFiles(ctx, [...body.imageIds, ...body.documentIds])
  if (await Product.exists({ orgId: ctx.orgId, sku: body.sku })) throw new AppError("CONFLICT", "SKU already exists", [{ field: "sku", message: "Already used" }])
  const { submitForApproval, reason, ...data } = body
  void reason
  const p = await Product.create({ ...data, orgId: ctx.orgId, slug: await uniqueSlug(data.name, data.strength), status: submitForApproval ? "pending_approval" : "draft", submittedAt: submitForApproval ? new Date() : undefined, restricted: ["controlled", "narcotic"].includes(data.prescriptionClass) })
  await ProductChange.create({ productId: p._id, version: 1, actor: actorOf(ctx), changes: [{ field: "created", from: null, to: p.status }] })
  await PriceHistory.create({ orgId: ctx.orgId, productId: p._id, previousPrice: null, newPrice: p.wholesalePrice, changedBy: { id: ctx.userId, name: ctx.name }, reason: "Initial price", effectiveFrom: new Date() })
  if (submitForApproval) await notifyAdmins({ event: "product.reviewed", title: "Product awaiting approval", body: `${p.name} ${p.strength}`, link: `/products/${p._id}` }, "products:moderate").catch(() => undefined)
  await appendAudit({ actor: actorOf(ctx), action: "product.created", entity: { type: "product", id: String(p._id), label: p.name }, ip: ctx.ip })
  return p
}

export async function updateProduct(ctx: Ctx, id: string, body: z.infer<typeof updateSchema>) {
  const p = await Product.findOne({ _id: id, orgId: ctx.orgId })
  if (!p) throw notFound("Product")
  if (["suspended", "archived"].includes(p.status)) throw invalidState(`Product is ${p.status} and cannot be edited`)
  if (body.categoryId) await assertCategory(body.categoryId)
  await assertOwnFiles(ctx, [...(body.imageIds ?? []).filter((x: string) => !p.imageIds.map(String).includes(x)), ...(body.documentIds ?? []).filter((x: string) => !(p.documentIds ?? []).map(String).includes(x))])
  if (body.sku && body.sku !== p.sku && (await Product.exists({ orgId: ctx.orgId, sku: body.sku }))) throw new AppError("CONFLICT", "SKU already exists", [{ field: "sku", message: "Already used" }])
  const { submitForApproval, reason, ...data } = body
  const before = p.toObject({ getters: false, virtuals: false }) as Record<string, unknown>
  const changes = diff(before, JSON.parse(JSON.stringify(data)) as Record<string, unknown>)
  if (!changes.length && !submitForApproval) return p
  const regulatedChanged = changes.some((c) => REGULATED.includes(c.field))
  const priceChanged = data.wholesalePrice != null && data.wholesalePrice !== p.wholesalePrice
  const prevPrice = p.wholesalePrice
  p.set(data)
  // Partial updates are validated against the stored values too (e.g. a new wholesale price above the existing MRP).
  if (p.mrp != null && p.wholesalePrice > p.mrp) throw new AppError("VALIDATION_ERROR", "Wholesale price cannot exceed MRP", [{ field: "wholesalePrice", message: "Above MRP" }])
  const badVariant = p.variants.findIndex((v) => v.mrp != null && v.wholesalePrice > v.mrp)
  if (badVariant >= 0) throw new AppError("VALIDATION_ERROR", "Variant wholesale price cannot exceed MRP", [{ field: `variants.${badVariant}.wholesalePrice`, message: "Above MRP" }])
  if (data.name || data.strength) p.slug = await uniqueSlug(p.name, p.strength, p._id)
  if (data.prescriptionClass) p.restricted = ["controlled", "narcotic"].includes(data.prescriptionClass) || p.restricted
  if (p.status === "active" && regulatedChanged) { p.status = "pending_approval"; p.statusReason = "Regulated fields changed; re-review required"; p.submittedAt = new Date() }
  if (submitForApproval && ["draft", "rejected", "inactive"].includes(p.status)) { p.status = "pending_approval"; p.submittedAt = new Date() }
  p.version += 1
  await p.save()
  await ProductChange.create({ productId: p._id, version: p.version, actor: actorOf(ctx), changes: changes.slice(0, 100), note: reason })
  if (priceChanged) await PriceHistory.create({ orgId: ctx.orgId, productId: p._id, previousPrice: prevPrice, newPrice: p.wholesalePrice, changedBy: { id: ctx.userId, name: ctx.name }, reason: reason ?? "Base price updated", effectiveFrom: new Date() })
  if (p.status === "pending_approval") await notifyAdmins({ event: "product.reviewed", title: "Product awaiting approval", body: `${p.name} ${p.strength}${regulatedChanged ? " (changed)" : ""}`, link: `/products/${p._id}` }, "products:moderate").catch(() => undefined)
  await appendAudit({ actor: actorOf(ctx), action: "product.updated", entity: { type: "product", id, label: p.name }, changes: changes.slice(0, 50), reason, ip: ctx.ip })
  return p
}

/* ------------------------------- Import (CSV/XLSX) ------------------------------- */
const IMPORT_COLUMNS = ["sku", "name", "brandName", "genericName", "manufacturer", "category", "strength", "dosageForm", "packageSize", "unit", "prescriptionClass", "wholesalePrice", "mrp", "taxRate", "minOrderQty", "registrationNumber", "storage", "activeIngredients"]
interface ImportJob { id: string; status: "queued" | "processing" | "completed" | "failed"; totalRows: number; processedRows: number; created: number; updated: number; failed: number; errors: { row: number; field?: string; message: string }[] }
const jobKey = (org: string, id: string) => `import:${org}:${id}`

async function runImport(ctx: Ctx, job: ImportJob, buf: Buffer, isCsv: boolean, mode: "create" | "upsert", submit: boolean) {
  const save = () => redis.set(jobKey(ctx.orgId!, job.id), JSON.stringify(job), "EX", 86400)
  try {
    const wb = new ExcelJS.Workbook()
    if (isCsv) { const { Readable } = await import("node:stream"); await wb.csv.read(Readable.from(buf)) } else await wb.xlsx.load(buf as never)
    const ws = wb.worksheets[0]
    if (!ws) throw new Error("The file has no sheets")
    const header = (ws.getRow(1).values as unknown[]).slice(1).map((v) => String(v ?? "").trim())
    const rows: Record<string, string>[] = []
    ws.eachRow((row, n) => { if (n === 1) return; const vals = (row.values as unknown[]).slice(1); const o: Record<string, string> = {}; header.forEach((h, i) => (o[h] = String((vals[i] as { text?: string })?.text ?? vals[i] ?? "").trim())); if (Object.values(o).some(Boolean)) rows.push(o) })
    if (rows.length > 5000) throw new Error("At most 5,000 rows per import")
    job.totalRows = rows.length
    job.status = "processing"
    await save()
    const cats = await Category.find({ active: true }).select("name slug").lean()
    const catBy = new Map(cats.flatMap((c) => [[c.name.toLowerCase(), String(c._id)], [c.slug, String(c._id)]]))
    for (const [i, r] of rows.entries()) {
      const rowNo = i + 2
      try {
        const ingredients = (r.activeIngredients || `${r.genericName}:${r.strength}`).split(";").map((x) => { const [name, strength] = x.split(":"); return { name: name?.trim(), strength: (strength ?? r.strength)?.trim() } })
        const input = parse(createSchema, {
          sku: r.sku, name: r.name, brandName: r.brandName || r.name, genericName: r.genericName, manufacturer: r.manufacturer, categoryId: catBy.get(r.category?.toLowerCase()) ?? "",
          strength: r.strength, dosageForm: r.dosageForm, packageSize: r.packageSize, unit: r.unit || "box", prescriptionClass: r.prescriptionClass?.toLowerCase(),
          wholesalePrice: Number(r.wholesalePrice), mrp: r.mrp ? Number(r.mrp) : undefined, tax: { taxable: true, rate: r.taxRate ? Number(r.taxRate) : 13, inclusive: false },
          minOrderQty: r.minOrderQty ? Number(r.minOrderQty) : 1, registrationNumber: r.registrationNumber || undefined,
          storage: { condition: (r.storage || "room_temperature").toLowerCase() }, activeIngredients: ingredients, submitForApproval: submit,
        })
        const existing = await Product.findOne({ orgId: ctx.orgId, sku: input.sku })
        if (existing) {
          if (mode === "create") throw new Error("SKU already exists")
          // `input` is already parsed (money in paisa). Columns the import does not carry (images, documents, variants,
          // availability) are left untouched instead of being reset to the schema defaults.
          const { imageIds, documentIds, variants, availability, ...rest } = input
          void imageIds; void documentIds; void variants; void availability
          await updateProduct(ctx, String(existing._id), rest as never)
          job.updated++
        } else { await createProduct(ctx, input); job.created++ }
      } catch (e) {
        job.failed++
        const details = (e as AppError).details
        if (details?.length) details.slice(0, 3).forEach((d) => job.errors.push({ row: rowNo, field: d.field, message: d.message }))
        else job.errors.push({ row: rowNo, message: (e as Error).message })
      }
      job.processedRows++
      if (job.processedRows % 50 === 0) await save()
    }
    job.status = "completed"
  } catch (e) {
    job.status = "failed"
    job.errors.push({ row: 0, message: (e as Error).message })
  }
  job.errors = job.errors.slice(0, 500)
  await save()
}

/** Queue payload for a product import (ctx.permissions travels as an array). */
export interface ImportJobData { ctx: Omit<Ctx, "permissions"> & { permissions: string[] }; job: ImportJob; fileKey: string; isCsv: boolean; mode: "create" | "upsert"; submit: boolean }

/** Worker handler for the "imports:products" job. */
export async function processProductImport(d: ImportJobData) {
  const ctx: Ctx = { ...d.ctx, permissions: new Set(d.ctx.permissions) }
  const buf = await getObject(d.fileKey)
  await runImport(ctx, d.job, buf, d.isCsv, d.mode, d.submit)
}
registerInline("imports", "products", (d) => processProductImport(d as ImportJobData))

/* ------------------------------- Router ------------------------------- */
export const productRouter = Router()
const LIST = { search: ["name", "genericName", "brandName", "sku", "manufacturer"], filters: { status: { path: "status" }, categoryId: { path: "categoryId", type: "id" as const }, prescriptionClass: { path: "prescriptionClass" }, availability: { path: "availability" }, restricted: { path: "restricted", type: "bool" as const } }, sort: { name: "name", createdAt: "createdAt", updatedAt: "updatedAt", wholesalePrice: "wholesalePrice" }, defaultSort: "-updatedAt" }

productRouter.get("/", requirePermission("products:read"), async (req, res) => {
  const ctx = ctxOf(req)
  const { items, meta } = await paginate(Product, req.query as Record<string, unknown>, LIST, { orgId: ctx.orgId, status: { $ne: "archived" } })
  const stock = await availableByProduct(items.map((p) => p._id))
  ok(res, await Promise.all(items.map((p) => productDTO(p, { stock }))), meta)
})
productRouter.get("/import/template", requirePermission("products:write"), async (_req, res) => {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet("Products")
  ws.addRow(IMPORT_COLUMNS)
  ws.addRow(["PCM-500-10", "Paracetamol 500mg Tablet", "Cetamol", "Paracetamol", "Acme Pharma", "Analgesics", "500mg", "tablet", "10x10", "box", "otc", 120, 150, 13, 10, "DDA-12345", "room_temperature", "Paracetamol:500mg"])
  ws.getRow(1).font = { bold: true }
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
  res.setHeader("Content-Disposition", 'attachment; filename="product-import-template.xlsx"')
  await wb.xlsx.write(res)
  res.end()
})
productRouter.post("/import", requirePermission("products:write"), requireVerifiedOrg, validateBody(z.object({ fileId: zId, mode: z.enum(["create", "upsert"]).default("create"), submitForApproval: z.boolean().default(false) })), async (req, res) => {
  const ctx = ctxOf(req)
  await assertOwnFiles(ctx, [req.body.fileId], ["import"])
  const f = await FileObject.findById(req.body.fileId).select("+key").lean()
  if (!f) throw notFound("File")
  const job: ImportJob = { id: randomToken(12), status: "queued", totalRows: 0, processedRows: 0, created: 0, updated: 0, failed: 0, errors: [] }
  await redis.set(jobKey(ctx.orgId!, job.id), JSON.stringify(job), "EX", 86400)
  // Processed by the background worker (BullMQ "imports" queue) so large files never block API requests; the client
  // polls GET /import/:id for progress.
  await enqueue("imports", "products", { ctx: { ...ctx, permissions: [...ctx.permissions] }, job, fileKey: f.key, isCsv: f.mimeType === "text/csv", mode: req.body.mode, submit: req.body.submitForApproval } satisfies ImportJobData, { attempts: 1 })
  created(res, job)
})
productRouter.get("/import/:id", requirePermission("products:write"), async (req, res) => {
  const j = await redis.get(jobKey(ctxOf(req).orgId!, String(req.params.id)))
  if (!j) throw notFound("Import job")
  ok(res, JSON.parse(j))
})
productRouter.post("/bulk", requirePermission("products:write"), validateBody(z.object({ ids: z.array(zId).min(1).max(200), action: z.enum(["activate", "deactivate", "archive", "submit", "set_availability"]), availability: z.enum(["in_stock", "out_of_stock", "made_to_order", "discontinued"]).optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  const { ids, action, availability } = req.body as { ids: string[]; action: string; availability?: string }
  const ps = await Product.find({ _id: { $in: ids }, orgId: ctx.orgId })
  const result = { updated: 0, skipped: [] as { id: string; reason: string }[] }
  for (const p of ps) {
    const from = p.status
    // Sellers can only activate products that admins already approved (inactive → active); drafts must be submitted.
    if (action === "activate") { if (p.status !== "inactive") { result.skipped.push({ id: String(p._id), reason: `Cannot activate a ${p.status} product` }); continue } p.status = "active" }
    else if (action === "deactivate") { if (p.status !== "active") { result.skipped.push({ id: String(p._id), reason: "Not active" }); continue } p.status = "inactive" }
    else if (action === "archive") { if (["suspended"].includes(p.status)) { result.skipped.push({ id: String(p._id), reason: "Suspended products cannot be archived" }); continue } p.status = "archived" }
    else if (action === "submit") { if (!["draft", "rejected"].includes(p.status)) { result.skipped.push({ id: String(p._id), reason: `Cannot submit a ${p.status} product` }); continue } p.status = "pending_approval"; p.submittedAt = new Date() }
    else if (action === "set_availability" && availability) p.availability = availability as P["availability"]
    await p.save()
    await ProductChange.create({ productId: p._id, version: p.version, actor: actorOf(ctx), changes: [{ field: action === "set_availability" ? "availability" : "status", from, to: action === "set_availability" ? availability : p.status }] })
    result.updated++
  }
  await appendAudit({ actor: actorOf(ctx), action: `product.bulk_${action}`, entity: { type: "product", id: ids.join(",").slice(0, 200), label: `${result.updated} products` }, ip: ctx.ip })
  ok(res, result)
})
productRouter.get("/:id", requirePermission("products:read"), async (req, res) => {
  const p = await Product.findOne({ _id: String(req.params.id), orgId: ctxOf(req).orgId })
  if (!p) throw notFound("Product")
  ok(res, await productDTO(p, { stock: await availableByProduct([p._id]) }))
})
productRouter.get("/:id/history", requirePermission("products:read"), async (req, res) => {
  const p = await Product.exists({ _id: String(req.params.id), orgId: ctxOf(req).orgId })
  if (!p) throw notFound("Product")
  ok(res, await ProductChange.find({ productId: String(req.params.id) }).sort({ createdAt: -1 }).limit(100))
})
productRouter.post("/", requirePermission("products:write"), requireVerifiedOrg, validateBody(createSchema), async (req, res) => created(res, await productDTO(await createProduct(ctxOf(req), req.body))))
productRouter.patch("/:id", requirePermission("products:write"), validateBody(updateSchema), async (req, res) => ok(res, await productDTO(await updateProduct(ctxOf(req), String(req.params.id), req.body))))
productRouter.post("/:id/submit-for-approval", requirePermission("products:write"), requireVerifiedOrg, async (req, res) => ok(res, await productDTO(await updateProduct(ctxOf(req), String(req.params.id), { submitForApproval: true }))))
productRouter.delete("/:id", requirePermission("products:write"), async (req, res) => {
  const ctx = ctxOf(req)
  const p = await Product.findOne({ _id: String(req.params.id), orgId: ctx.orgId })
  if (!p) throw notFound("Product")
  const { SellerOrder } = await import("../orders/order.models.js")
  // Products with order history are archived, never deleted (traceability).
  if (p.status === "draft" && !(await SellerOrder.exists({ "items.productId": p._id }))) await p.deleteOne()
  else { p.status = "archived"; await p.save() }
  await appendAudit({ actor: actorOf(ctx), action: "product.removed", entity: { type: "product", id: String(p._id), label: p.name }, ip: ctx.ip })
  ok(res, { id: String(p._id) })
})

export { toMinor }
