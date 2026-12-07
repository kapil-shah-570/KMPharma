import { Router } from "express"
import { notFound } from "../../lib/errors.js"
import { sendExport } from "../../lib/export.js"
import { ok } from "../../lib/http.js"
import { oid } from "../../lib/mongo.js"
import { requirePermission } from "../../middleware/auth.js"
import { ctxOf } from "../../middleware/context.js"
import type { Portal } from "../identity/permissions.js"
import { adminOverview, buyerOverview, sellerOverview } from "./analytics.service.js"
import { ADMIN_REPORTS, BUYER_REPORTS, parseParams, SELLER_REPORTS } from "./reports.service.js"

const REGISTRY = { buyer: BUYER_REPORTS, seller: SELLER_REPORTS, admin: ADMIN_REPORTS }

/** Mounted at the portal root: /analytics/overview, /reports/:key, /reports/:key/export. */
export function reportsRouter(portal: Portal) {
  const r = Router()
  r.get("/analytics/overview", requirePermission("dashboard:read"), async (req, res) => {
    const ctx = ctxOf(req)
    const p = parseParams(req.query as Record<string, unknown>, ctx.orgId)
    if (portal === "buyer") return ok(res, await buyerOverview(oid(ctx.orgId!), p, typeof req.query.branchId === "string" && req.query.branchId ? req.query.branchId : undefined))
    if (portal === "seller") return ok(res, await sellerOverview(oid(ctx.orgId!), p))
    ok(res, await adminOverview(p))
  })
  const build = async (key: string, q: Record<string, unknown>, orgId?: string) => {
    const fn = Object.hasOwn(REGISTRY[portal], key) ? REGISTRY[portal][key] : undefined
    if (!fn) throw notFound("Report")
    return fn(parseParams(q, orgId))
  }
  r.get("/reports", requirePermission("reports:read"), (_req, res) => ok(res, Object.keys(REGISTRY[portal])))
  r.get("/reports/:key", requirePermission("reports:read"), async (req, res) => ok(res, await build(String(req.params.key), req.query as Record<string, unknown>, ctxOf(req).orgId)))
  r.get("/reports/:key/export", requirePermission("reports:read"), async (req, res) => {
    const rep = await build(String(req.params.key), req.query as Record<string, unknown>, ctxOf(req).orgId)
    const fmt = String(req.query.format ?? "csv")
    await sendExport(res, `${String(req.params.key)}-${String(req.query.from ?? "")}-${String(req.query.to ?? "")}`, fmt === "pdf" ? "csv" : fmt, rep.table.rows, rep.table.columns.map((c) => ({ header: c.label, value: (row: Record<string, unknown>) => row[c.key] as string | number | null })))
  })
  /** Finance statements reuse report builders (sales/payables). */
  r.get("/finance/reports/:kind", requirePermission("finance:read"), async (req, res) => {
    const key = portal === "buyer" ? ({ payables: "payables", spend: "spend-summary" } as Record<string, string>)[String(req.params.kind)] ?? "payables" : ({ receivables: "outstanding-payments", sales: "monthly-sales" } as Record<string, string>)[String(req.params.kind)] ?? "outstanding-payments"
    const rep = await build(key, req.query as Record<string, unknown>, ctxOf(req).orgId)
    await sendExport(res, `${String(req.params.kind)}-statement`, String(req.query.format ?? "csv"), rep.table.rows, rep.table.columns.map((c) => ({ header: c.label, value: (row: Record<string, unknown>) => row[c.key] as string | number | null })))
  })
  return r
}
