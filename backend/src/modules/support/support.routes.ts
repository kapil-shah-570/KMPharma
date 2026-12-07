import { Router } from "express"
import { z } from "zod"
import { AppError, invalidState, notFound } from "../../lib/errors.js"
import { created, ok } from "../../lib/http.js"
import { isOid } from "../../lib/mongo.js"
import { paginate } from "../../lib/query.js"
import { zId } from "../../lib/validators.js"
import { requirePermission } from "../../middleware/auth.js"
import { ctxOf, type Ctx } from "../../middleware/context.js"
import { validateBody } from "../../middleware/validate.js"
import { nextNumber } from "../common/counter.model.js"
import { assertOwnFiles, fileRefs, shareFiles } from "../files/files.service.js"
import { Member, Organization } from "../identity/models.js"
import { notifyAdmins, notifyOrg } from "../notifications/notify.js"
import { emitTo, setConversationGuard } from "../../sockets/io.js"
import { Conversation, Message, SupportTicket } from "../commerce/models.js"

type Side = "seller" | "buyer"
const other = (s: Side): Side => (s === "seller" ? "buyer" : "seller")
const orgField = (s: Side) => (s === "seller" ? "sellerOrgId" : "buyerOrgId")

// Socket rooms: a user may join a conversation only if their org is a party to it.
setConversationGuard(async (conversationId: string, userId: string) => {
  if (!isOid(conversationId)) return false
  const m = await Member.findOne({ userId }).select("orgId portal").lean()
  if (!m?.orgId || !["seller", "buyer"].includes(m.portal)) return false
  return !!(await Conversation.exists({ _id: conversationId, [orgField(m.portal as Side)]: m.orgId }))
})

async function convDTO(c: InstanceType<typeof Conversation>, side: Side) {
  return {
    id: String(c._id), subject: c.subject, reference: c.reference,
    counterparty: side === "seller" ? { id: String(c.buyerOrgId), name: c.buyer?.name } : { id: String(c.sellerOrgId), name: c.seller?.name },
    lastMessage: c.lastMessage, unreadCount: c.unread?.[side] ?? 0, updatedAt: c.updatedAt, createdAt: c.createdAt,
  }
}

export function conversationsRouter(side: Side) {
  const r = Router()
  r.use(requirePermission("messages:use"))
  const own = async (ctx: Ctx, id: string) => { const c = await Conversation.findOne({ _id: id, [orgField(side)]: ctx.orgId }); if (!c) throw notFound("Conversation"); return c }

  r.get("/", async (req, res) => {
    const ctx = ctxOf(req)
    const { items, meta } = await paginate(Conversation, req.query as Record<string, unknown>, { search: ["subject", "buyer.name", "seller.name", "reference.label"], filters: { referenceType: { path: "reference.type" } }, sort: { updatedAt: "updatedAt" }, defaultSort: "-updatedAt" }, { [orgField(side)]: ctx.orgId })
    ok(res, await Promise.all(items.map((c) => convDTO(c, side))), meta)
  })
  r.get("/:id", async (req, res) => ok(res, await convDTO(await own(ctxOf(req), String(req.params.id)), side)))
  r.get("/:id/messages", async (req, res) => {
    const c = await own(ctxOf(req), String(req.params.id))
    const before = typeof req.query.before === "string" ? new Date(req.query.before) : new Date()
    const msgs = await Message.find({ conversationId: c._id, createdAt: { $lt: before } }).sort({ createdAt: -1 }).limit(50)
    const files = await fileRefs(msgs.flatMap((m) => m.attachmentIds))
    ok(res, msgs.reverse().map((m) => ({ id: String(m._id), side: m.side, author: m.author, text: m.text, mine: m.side === side, attachments: m.attachmentIds.map((id) => files.get(String(id))).filter(Boolean), createdAt: m.createdAt })))
  })

  /** Start (or reuse) a conversation with a counterparty about an optional reference. */
  r.post("/", validateBody(z.object({ counterpartyId: zId.optional(), supplierId: zId.optional(), buyerId: zId.optional(), subject: z.string().trim().min(2).max(200).optional(), reference: z.object({ type: z.enum(["order", "rfq", "product", "general"]), id: z.string().max(40).optional(), label: z.string().max(200).optional() }).optional(), message: z.string().trim().min(1).max(5000) })), async (req, res) => {
    const ctx = ctxOf(req)
    const cpId = req.body.counterpartyId ?? req.body.supplierId ?? req.body.buyerId
    if (!cpId) throw new AppError("VALIDATION_ERROR", "Choose who to message")
    const cp = await Organization.findOne({ _id: cpId, kind: other(side), status: { $in: ["verified", "expired"] } })
    if (!cp) throw notFound("Organization")
    const me = await Organization.findById(ctx.orgId).select("legalName")
    // Sellers may only start conversations with buyers they have a relationship with (anti-spam).
    if (side === "seller") {
      const { SellerOrder } = await import("../orders/order.models.js")
      const { RFQ } = await import("../commerce/models.js")
      const rel = (await SellerOrder.exists({ sellerOrgId: ctx.orgId, buyerOrgId: cp._id })) || (await RFQ.exists({ buyerOrgId: cp._id, $or: [{ supplierIds: ctx.orgId }, { visibility: "open" }] }))
      if (!rel) throw new AppError("FORBIDDEN", "You can message buyers after they order from you or invite you to an RFQ")
    }
    const parties = side === "seller" ? { sellerOrgId: ctx.orgId, buyerOrgId: cp._id } : { sellerOrgId: cp._id, buyerOrgId: ctx.orgId }
    const ref = req.body.reference ?? { type: "general" }
    let c = await Conversation.findOne({ ...parties, "reference.type": ref.type, "reference.id": ref.id ?? null })
    if (!c) c = await Conversation.create({ ...parties, seller: { name: side === "seller" ? me?.legalName : cp.legalName }, buyer: { name: side === "buyer" ? me?.legalName : cp.legalName }, subject: req.body.subject ?? ref.label ?? "Conversation", reference: ref })
    await post(ctx, c, req.body.message, [])
    created(res, await convDTO(c, side))
  })

  async function post(ctx: Ctx, c: InstanceType<typeof Conversation>, text: string, attachmentIds: string[]) {
    await assertOwnFiles(ctx, attachmentIds)
    const m = await Message.create({ conversationId: c._id, side, authorId: ctx.userId, author: ctx.name, text, attachmentIds })
    const target = side === "seller" ? c.buyerOrgId : c.sellerOrgId
    await shareFiles(attachmentIds, String(target), ctx.orgId)
    await Conversation.updateOne({ _id: c._id }, { $set: { lastMessage: { text: text.slice(0, 200), at: new Date(), side } }, $inc: { [`unread.${other(side)}`]: 1 } })
    emitTo(`conversation:${c._id}`, "message:new", { id: String(m._id), conversationId: String(c._id), side, author: ctx.name, text, createdAt: m.createdAt })
    await notifyOrg(String(target), { event: "message.new", title: `Message from ${ctx.name}`, body: text.slice(0, 140), link: side === "seller" ? `/account/messages?c=${c._id}` : `/messages?c=${c._id}` }, "messages:use").catch(() => undefined)
    return m
  }

  r.post("/:id/messages", validateBody(z.object({ text: z.string().trim().max(5000).optional(), message: z.string().trim().max(5000).optional(), attachmentIds: z.array(zId).max(5).default([]) })), async (req, res) => {
    const ctx = ctxOf(req)
    const c = await own(ctx, String(req.params.id))
    const text = req.body.text ?? req.body.message ?? ""
    if (!text && !req.body.attachmentIds.length) throw new AppError("VALIDATION_ERROR", "Message is empty")
    const m = await post(ctx, c, text, req.body.attachmentIds)
    created(res, { id: String(m._id), side, author: m.author, text: m.text, mine: true, createdAt: m.createdAt })
  })
  r.post("/:id/read", async (req, res) => {
    const c = await own(ctxOf(req), String(req.params.id))
    await Conversation.updateOne({ _id: c._id }, { $set: { [`unread.${side}`]: 0 } })
    ok(res, { read: true })
  })
  return r
}

/* ------------------------------- Support tickets (customer side) ------------------------------- */
export function ticketsRouter(portal: Side) {
  const r = Router()
  r.use(requirePermission("support:use"))
  const dto = async (t: InstanceType<typeof SupportTicket>) => {
    const files = await fileRefs(t.messages.flatMap((m) => m.attachmentIds))
    return { ...(t.toJSON() as object), messages: t.messages.filter((m) => !m.internal).map((m) => ({ id: String(m._id), author: m.author, side: m.side, message: m.message, attachments: m.attachmentIds.map((id) => files.get(String(id))).filter(Boolean), createdAt: m.createdAt })) }
  }
  const own = async (ctx: Ctx, id: string) => { const t = await SupportTicket.findOne({ _id: id, orgId: ctx.orgId, portal }); if (!t) throw notFound("Ticket"); return t }
  r.get("/", async (req, res) => { const { items, meta } = await paginate(SupportTicket, req.query as Record<string, unknown>, { search: ["number", "subject"], filters: { status: { path: "status" }, category: { path: "category" }, priority: { path: "priority" } }, dateField: "createdAt" }, { orgId: ctxOf(req).orgId, portal }); ok(res, await Promise.all(items.map(dto)), meta) })
  r.get("/:id", async (req, res) => ok(res, await dto(await own(ctxOf(req), String(req.params.id)))))
  r.post("/", validateBody(z.object({ subject: z.string().trim().min(3).max(200), category: z.string().max(40).default("general"), priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"), message: z.string().trim().min(5).max(5000), attachmentIds: z.array(zId).max(5).default([]), reference: z.object({ type: z.string().max(30), id: z.string().max(40) }).optional() })), async (req, res) => {
    const ctx = ctxOf(req)
    await assertOwnFiles(ctx, req.body.attachmentIds)
    const org = await Organization.findById(ctx.orgId).select("legalName")
    const slaH = { urgent: 4, high: 12, normal: 24, low: 72 }[req.body.priority as "low"]
    const t = await SupportTicket.create({ number: await nextNumber("TKT"), portal, orgId: ctx.orgId, orgName: org?.legalName, subject: req.body.subject, category: req.body.category, priority: req.body.priority, reference: req.body.reference, createdBy: { id: ctx.userId, name: ctx.name }, slaDueAt: new Date(Date.now() + slaH * 3600_000), messages: [{ authorId: ctx.userId, author: ctx.name, side: "customer", message: req.body.message, attachmentIds: req.body.attachmentIds }] })
    await notifyAdmins({ event: "other", title: `New ticket ${t.number}`, body: t.subject, link: `/support/tickets/${t._id}` }, "support:read").catch(() => undefined)
    created(res, await dto(t))
  })
  r.post("/:id/messages", validateBody(z.object({ message: z.string().trim().min(1).max(5000), attachmentIds: z.array(zId).max(5).default([]) })), async (req, res) => {
    const ctx = ctxOf(req)
    const t = await own(ctx, String(req.params.id))
    if (t.status === "closed") throw invalidState("Ticket is closed. Open a new ticket.")
    await assertOwnFiles(ctx, req.body.attachmentIds)
    t.messages.push({ authorId: ctx.userId, author: ctx.name, side: "customer", message: req.body.message, attachmentIds: req.body.attachmentIds, createdAt: new Date() })
    if (t.status === "resolved" || t.status === "pending") t.status = "open"
    await t.save()
    ok(res, await dto(t))
  })
  r.post("/:id/close", async (req, res) => { const t = await own(ctxOf(req), String(req.params.id)); t.status = "closed"; await t.save(); ok(res, await dto(t)) })
  return r
}
