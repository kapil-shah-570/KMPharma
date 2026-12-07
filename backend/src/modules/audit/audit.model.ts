// Must come first: registers the global serialization plugin (id, money, private fields) before schemas compile.
import "../../lib/mongo.js"
import mongoose, { Schema, type ClientSession } from "mongoose"
import { sha256 } from "../../lib/crypto.js"
import { logger } from "../../lib/logger.js"

const AuditSchema = new Schema({
  seq: { type: Number, required: true, unique: true },
  actor: { id: String, name: String, type: { type: String, enum: ["admin", "seller", "buyer", "system"] }, role: String, orgId: String },
  action: { type: String, required: true, index: true },
  entity: { type: { type: String, required: true }, id: { type: String, required: true }, label: String },
  reason: String,
  changes: [{ _id: false, field: String, from: Schema.Types.Mixed, to: Schema.Types.Mixed }],
  ip: String,
  stepUp: { type: Boolean, default: false },
  hash: { type: String, required: true },
  prevHash: { type: String, required: true },
  createdAt: { type: Date, default: Date.now, index: true },
}, { versionKey: false })
AuditSchema.index({ "entity.type": 1, "entity.id": 1, seq: -1 })
AuditSchema.index({ "actor.id": 1, seq: -1 })
// Append-only at the application layer; additionally restrict update/delete via DB role in production.
for (const op of ["updateOne", "updateMany", "findOneAndUpdate", "deleteOne", "deleteMany", "findOneAndDelete", "replaceOne"] as const) {
  AuditSchema.pre(op, function () { throw new Error("Audit log is append-only") })
}
export const AuditLog = mongoose.model("AuditLog", AuditSchema)

const HeadSchema = new Schema({ _id: String, seq: Number, hash: String })
const AuditHead = mongoose.model("AuditHead", HeadSchema)

const GENESIS = "0".repeat(64)
/** Deterministic JSON: recursively sorted keys, undefined dropped. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null)
  if (v instanceof Date) return JSON.stringify(v.toISOString())
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`
  const entries = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))
  return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(",")}}`
}

/** The exact record that is hashed — identical on write and verify regardless of Mongoose defaults. */
function normalize(e: { seq: number; actor: AuditInput["actor"]; action: string; entity: AuditInput["entity"]; reason?: string | null; changes?: AuditInput["changes"] | null; ip?: string | null; stepUp?: boolean | null; createdAt: Date }) {
  return {
    seq: e.seq,
    actor: { id: e.actor.id, name: e.actor.name, type: e.actor.type, role: e.actor.role ?? null, orgId: e.actor.orgId ?? null },
    action: e.action,
    entity: { type: e.entity.type, id: String(e.entity.id), label: e.entity.label ?? null },
    reason: e.reason ?? null,
    changes: (e.changes ?? []).map((c) => ({ field: c.field, from: c.from ?? null, to: c.to ?? null })),
    ip: e.ip ?? null,
    stepUp: !!e.stepUp,
    createdAt: e.createdAt.toISOString(),
  }
}

export interface AuditInput {
  actor: { id: string; name: string; type: "admin" | "seller" | "buyer" | "system"; role?: string; orgId?: string }
  action: string
  entity: { type: string; id: string; label?: string }
  reason?: string
  changes?: { field: string; from: unknown; to: unknown }[]
  ip?: string
  stepUp?: boolean
}

/**
 * Hash-chained append. Uses a compare-and-swap on the chain head so concurrent writers
 * produce a gapless, ordered chain. Pass the caller's session to commit atomically with the change.
 */
export async function appendAudit(input: AuditInput, session?: ClientSession) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const head = (await AuditHead.findById("chain").session(session ?? null).lean()) ?? { seq: 0, hash: GENESIS }
    const seq = (head.seq ?? 0) + 1
    const createdAt = new Date()
    const hash = sha256((head.hash ?? GENESIS) + canonical(normalize({ seq, ...input, createdAt })))
    const swapped = await AuditHead.findOneAndUpdate(
      head.seq ? { _id: "chain", seq: head.seq } : { _id: "chain", seq: { $exists: false } },
      { $set: { seq, hash } },
      { upsert: !head.seq, new: true, session },
    ).catch((e: { code?: number }) => (e.code === 11000 ? null : Promise.reject(e)))
    if (!swapped) continue
    await AuditLog.create([{ ...input, seq, hash, prevHash: head.hash ?? GENESIS, createdAt }], { session })
    return
  }
  logger.error({ input }, "audit append contention")
  throw new Error("Could not append audit entry")
}

/** Recomputes the chain; returns the first broken sequence number, if any. */
export async function verifyChain(limit = 100_000) {
  let prev = GENESIS
  let checked = 0
  const cursor = AuditLog.find().sort({ seq: 1 }).limit(limit).lean().cursor()
  for await (const raw of cursor) {
    const e = raw as unknown as Parameters<typeof normalize>[0] & { hash: string; prevHash: string }
    const expected = sha256(prev + canonical(normalize(e)))
    if (e.prevHash !== prev || e.hash !== expected) return { intact: false, checkedThrough: checked, firstBrokenSeq: e.seq, checkedAt: new Date() }
    prev = e.hash
    checked = e.seq
  }
  return { intact: true, checkedThrough: checked, checkedAt: new Date() }
}
