import { Router, type Request } from "express"
import type { Model } from "mongoose"
import type { ZodTypeAny } from "zod"
import { appendAudit } from "../modules/audit/audit.model.js"
import { requirePermission } from "../middleware/auth.js"
import { actorOf, ctxOf, type Ctx } from "../middleware/context.js"
import { parse } from "../middleware/validate.js"
import { notFound } from "./errors.js"
import { sendExport, type Column } from "./export.js"
import { created, ok } from "./http.js"
import { isOid } from "./mongo.js"
import { findAllForExport, paginate, type ListSpec } from "./query.js"

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface CrudOptions<T> {
  model: Model<T>
  /** Entity label used for audit + errors. */
  entity: string
  list: ListSpec
  /** Server-side scope merged (AND) into every query, e.g. tenant isolation. Never derived from client input. */
  scope: (ctx: Ctx, req: Request) => Record<string, unknown>
  /** Fields stamped on create from the context (e.g. orgId). */
  stamp?: (ctx: Ctx) => Record<string, unknown>
  read: string
  write?: string
  create?: ZodTypeAny
  update?: ZodTypeAny
  remove?: boolean | "soft"
  toDTO?: (doc: any, ctx: Ctx) => unknown | Promise<unknown>
  /** Batched DTO for a whole page (preferred over toDTO: avoids one lookup per row). */
  toDTOMany?: (docs: any[], ctx: Ctx) => Promise<unknown[]>
  beforeCreate?: (ctx: Ctx, data: any) => Promise<any> | any
  beforeUpdate?: (ctx: Ctx, data: any, doc: any) => Promise<any> | any
  exportColumns?: Column<any>[]
}

/** Standard REST collection: GET / (paginated, filtered), GET /export, GET /:id, POST /, PATCH /:id, DELETE /:id. */
export function crud<T>(o: CrudOptions<T>) {
  const r = Router()
  const dto = async (d: any, ctx: Ctx) => (o.toDTOMany ? (await o.toDTOMany([d], ctx))[0] : o.toDTO ? o.toDTO(d, ctx) : d)
  const dtos = (ds: any[], ctx: Ctx) => (o.toDTOMany ? o.toDTOMany(ds, ctx) : Promise.all(ds.map((d) => dto(d, ctx))))
  const findOne = async (req: Request) => {
    const id = String(req.params.id)
    if (!isOid(id)) throw notFound(o.entity)
    const d = await o.model.findOne({ _id: id, ...o.scope(ctxOf(req), req) } as any)
    if (!d) throw notFound(o.entity)
    return d
  }

  r.get("/", requirePermission(o.read), async (req, res) => {
    const ctx = ctxOf(req)
    const { items, meta } = await paginate(o.model, req.query as Record<string, unknown>, o.list, o.scope(ctx, req) as any)
    ok(res, await dtos(items, ctx), meta)
  })

  if (o.exportColumns) {
    r.get("/export", requirePermission(o.read), async (req, res) => {
      const ctx = ctxOf(req)
      const rows = await findAllForExport(o.model, req.query as Record<string, unknown>, o.list, o.scope(ctx, req) as any)
      const json = JSON.parse(JSON.stringify(await dtos(rows, ctx)))
      await sendExport(res, o.entity.toLowerCase().replace(/\s+/g, "-"), String(req.query.format ?? "csv"), json, o.exportColumns!)
    })
  }

  r.get("/:id", requirePermission(o.read), async (req, res) => ok(res, await dto(await findOne(req), ctxOf(req))))

  if (o.write && o.create) {
    r.post("/", requirePermission(o.write), async (req, res) => {
      const ctx = ctxOf(req)
      let data = parse(o.create!, req.body)
      if (o.beforeCreate) data = await o.beforeCreate(ctx, data)
      const doc = await o.model.create({ ...data, ...(o.stamp?.(ctx) ?? {}) })
      await appendAudit({ actor: actorOf(ctx), action: `${o.entity.toLowerCase().replace(/\s+/g, "_")}.created`, entity: { type: o.entity, id: String(doc._id), label: (doc as any).name ?? (doc as any).number }, ip: ctx.ip })
      created(res, await dto(doc, ctx))
    })
  }

  if (o.write && o.update) {
    r.patch("/:id", requirePermission(o.write), async (req, res) => {
      const ctx = ctxOf(req)
      const doc: any = await findOne(req)
      let data = parse(o.update!, req.body)
      if (o.beforeUpdate) data = await o.beforeUpdate(ctx, data, doc)
      const changes = Object.entries(data).filter(([k, v]) => JSON.stringify(doc.get(k)) !== JSON.stringify(v)).map(([k, v]) => ({ field: k, from: doc.get(k), to: v }))
      doc.set(data)
      await doc.save()
      if (changes.length) await appendAudit({ actor: actorOf(ctx), action: `${o.entity.toLowerCase().replace(/\s+/g, "_")}.updated`, entity: { type: o.entity, id: String(doc._id), label: doc.name ?? doc.number }, changes: changes.slice(0, 50), ip: ctx.ip })
      ok(res, await dto(doc, ctx))
    })
  }

  if (o.write && o.remove) {
    r.delete("/:id", requirePermission(o.write), async (req, res) => {
      const ctx = ctxOf(req)
      const doc: any = await findOne(req)
      if (o.remove === "soft") { doc.set({ status: "inactive" }); await doc.save() } else await doc.deleteOne()
      await appendAudit({ actor: actorOf(ctx), action: `${o.entity.toLowerCase().replace(/\s+/g, "_")}.deleted`, entity: { type: o.entity, id: String(doc._id), label: doc.name ?? doc.number }, ip: ctx.ip })
      ok(res, { id: String(doc._id) })
    })
  }
  return r
}

/** Tenant scope helpers. */
export const byOrg = (field = "orgId") => (ctx: Ctx) => ({ [field]: ctx.orgId })
