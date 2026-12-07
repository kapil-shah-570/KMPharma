import type { FilterQuery, Model, PopulateOptions } from "mongoose"
import { z } from "zod"
import { badRequest } from "./errors.js"
import { isOid } from "./mongo.js"
import type { Meta } from "./http.js"

export interface ListSpec {
  /** Fields searchable with `search` (case-insensitive, escaped regex). */
  search?: string[]
  /** Allowed sort keys (API name → db path). */
  sort?: Record<string, string>
  defaultSort?: string
  /** Allowed equality filters (API name → db path + type). Comma-separated values become $in. */
  filters?: Record<string, { path: string; type?: "string" | "id" | "bool" | "number" }>
  /** Date range field for `from` / `to`. */
  dateField?: string
  populate?: PopulateOptions | (string | PopulateOptions)[]
  maxLimit?: number
}

const base = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).default(20),
  search: z.string().trim().max(100).optional(),
  sort: z.string().max(50).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}/).optional(),
})

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** Builds a safe Mongo filter from whitelisted query params only. Unknown params are ignored. */
export function buildQuery(query: Record<string, unknown>, spec: ListSpec, scope: FilterQuery<unknown> = {}) {
  const q = base.parse(query)
  const filter: Record<string, unknown> = {}
  if (q.search && spec.search?.length) {
    const rx = new RegExp(escapeRegex(q.search), "i")
    filter.$or = spec.search.map((f) => ({ [f]: rx }))
  }
  for (const [key, def] of Object.entries(spec.filters ?? {})) {
    const raw = query[key]
    if (raw === undefined || raw === "" || raw === "all" || typeof raw !== "string") continue
    const values = raw.split(",").map((v) => v.trim()).filter(Boolean).slice(0, 50)
    const cast = values.map((v) => {
      if (def.type === "id") { if (!isOid(v)) throw badRequest(`Invalid ${key}`); return v }
      if (def.type === "bool") return v === "true"
      if (def.type === "number") { const n = Number(v); if (Number.isNaN(n)) throw badRequest(`Invalid ${key}`); return n }
      return v
    })
    filter[def.path] = cast.length === 1 ? cast[0] : { $in: cast }
  }
  if (spec.dateField && (q.from || q.to)) {
    const range: Record<string, Date> = {}
    if (q.from) range.$gte = new Date(q.from)
    if (q.to) range.$lte = new Date(new Date(q.to).getTime() + 864e5 - 1)
    filter[spec.dateField] = range
  }
  let sort: Record<string, 1 | -1> = { createdAt: -1 }
  const sortKey = q.sort ?? spec.defaultSort
  if (sortKey) {
    const desc = sortKey.startsWith("-")
    const k = desc ? sortKey.slice(1) : sortKey
    const path = spec.sort?.[k]
    if (path) sort = { [path]: desc ? -1 : 1, _id: desc ? -1 : 1 }
  }
  const limit = Math.min(q.limit, spec.maxLimit ?? 100)
  // Tenant/permission scope is ANDed, never merged: client filters can narrow but cannot override it.
  const scoped = Object.keys(scope).length ? (Object.keys(filter).length ? { $and: [scope, filter] } : { ...scope }) : filter
  return { filter: scoped, sort, page: q.page, limit }
}

export async function paginate<T>(model: Model<T>, query: Record<string, unknown>, spec: ListSpec, scope: FilterQuery<T> = {}) {
  const { filter, sort, page, limit } = buildQuery(query, spec, scope as FilterQuery<unknown>)
  const [items, total] = await Promise.all([
    model.find(filter as FilterQuery<T>).sort(sort).skip((page - 1) * limit).limit(limit).populate((spec.populate ?? []) as PopulateOptions[]),
    model.countDocuments(filter as FilterQuery<T>),
  ])
  const meta: Meta = { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
  return { items, meta }
}

/** Same filter without pagination, capped for exports. */
export async function findAllForExport<T>(model: Model<T>, query: Record<string, unknown>, spec: ListSpec, scope: FilterQuery<T> = {}, cap = 10_000) {
  const { filter, sort } = buildQuery({ ...query, page: 1, limit: 1 }, spec, scope as FilterQuery<unknown>)
  return model.find(filter as FilterQuery<T>).sort(sort).limit(cap).populate((spec.populate ?? []) as PopulateOptions[])
}
