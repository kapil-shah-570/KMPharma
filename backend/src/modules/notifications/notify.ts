import { enqueue, registerInline } from "../../jobs/queues.js"
import { sendMail } from "../../integrations/mailer.js"
import { sendSms } from "../../integrations/sms.js"
import { emitTo, rooms } from "../../sockets/io.js"
import { Member, User } from "../identity/models.js"
import { Notification, NotificationTemplate } from "./notification.model.js"

/** Event → preference group used in user notification settings. */
const GROUP: Record<string, string> = {
  "order.new": "order_new", "order.updated": "order_update", "order.cancellation": "order_update", "shipment.updated": "shipment",
  "rfq.new": "rfq_new", "quotation.new": "quotation", "po.approval": "approval", "payment.received": "payment", "invoice.issued": "payment",
  "inventory.alert": "inventory", "product.reviewed": "product_review", "message.new": "messages", "compliance.notice": "compliance",
  "license.expiring": "compliance", "org.status": "compliance", "recall.notice": "compliance",
}

const render = (tpl: string, vars: Record<string, unknown>) => tpl.replace(/{{\s*(\w+)\s*}}/g, (_, k: string) => String(vars[k] ?? ""))

export interface NotifyInput {
  event: string
  title: string
  body: string
  link?: string
  vars?: Record<string, unknown>
  /** compliance/security notices bypass opt-outs for email */
  critical?: boolean
  /** In-app + realtime only (the caller already sent its own email/SMS, e.g. the bill with the PDF attached). */
  inAppOnly?: boolean
}

/** Fan-out to specific users: in-app + realtime, then email/SMS per user preferences (async via queue). */
export async function notifyUsers(userIds: string[], n: NotifyInput) {
  const unique = [...new Set(userIds.map(String))]
  if (!unique.length) return
  const docs = await Notification.insertMany(unique.map((userId) => ({ userId, type: n.event, title: n.title, body: n.body, link: n.link })))
  docs.forEach((d) => emitTo(rooms.user(String(d.userId)), "notification:new", d.toJSON()))
  if (!n.inAppOnly) await enqueue("notifications", "deliver", { userIds: unique, ...n })
}

/** Notify every member of an org holding a permission (e.g. all "orders:read" members of a seller). */
export async function notifyOrg(orgId: string, n: NotifyInput, permission?: string) {
  const members = await Member.find({ orgId, ...(permission ? { $or: [{ permissions: permission }, { role: { $in: ["owner"] } }] } : {}) }).select("userId").lean()
  await notifyUsers(members.map((m) => String(m.userId)), n)
}

export async function notifyAdmins(n: NotifyInput, permission: string) {
  const members = await Member.find({ portal: "admin", $or: [{ permissions: permission }, { role: "super_admin" }] }).select("userId").lean()
  await notifyUsers(members.map((m) => String(m.userId)), n)
}

/** Queue worker: external channels. */
export async function deliver(data: { userIds: string[] } & NotifyInput) {
  const users = await User.find({ _id: { $in: data.userIds }, status: "active" }).select("email phone notificationPrefs emailVerified phoneVerified").lean()
  const group = GROUP[data.event] ?? "other"
  const [emailTpl, smsTpl] = await Promise.all([
    NotificationTemplate.findOne({ key: data.event, channel: "email", active: true }).lean(),
    NotificationTemplate.findOne({ key: data.event, channel: "sms", active: true }).lean(),
  ])
  for (const u of users) {
    const prefs = ((u.notificationPrefs as Record<string, { email?: boolean; sms?: boolean }> | undefined) ?? {})[group] ?? { email: true, sms: false }
    const vars = { ...data.vars, title: data.title, body: data.body, link: data.link ?? "" }
    if ((prefs.email !== false || data.critical) && u.email) {
      await enqueue("email", "send", { to: u.email, subject: emailTpl?.subject ? render(emailTpl.subject, vars) : data.title, text: emailTpl ? render(emailTpl.body, vars) : `${data.body}\n\n${data.link ?? ""}` })
    }
    if (prefs.sms && u.phone && u.phoneVerified) {
      await enqueue("sms", "send", { to: u.phone, text: smsTpl ? render(smsTpl.body, vars) : `${data.title}: ${data.body}`.slice(0, 160) })
    }
  }
}

registerInline("notifications", "deliver", (d) => deliver(d as Parameters<typeof deliver>[0]))
registerInline("email", "send", (d) => { const x = d as { to: string; subject: string; text: string }; return sendMail(x.to, x.subject, x.text) })
registerInline("sms", "send", (d) => { const x = d as { to: string; text: string }; return sendSms(x.to, x.text) })
