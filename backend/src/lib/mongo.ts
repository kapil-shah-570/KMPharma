import mongoose, { type ClientSession, type Schema } from "mongoose"
import { env } from "../config/env.js"
import { logger } from "./logger.js"

/**
 * Global serialization plugin:
 * - `_id` → `id`, drops `__v`
 * - paths declared with `{ money: true }` are stored as integer minor units and emitted as major units
 * - paths declared with `{ private: true }` are never serialized (secrets, hashes)
 */
function serializationPlugin(schema: Schema) {
  const money: string[] = []
  const hidden: string[] = []
  schema.eachPath((path, type) => {
    const o = (type as unknown as { options?: Record<string, unknown> }).options ?? {}
    if (o.money) money.push(path)
    if (o.private) hidden.push(path)
    // arrays of numbers marked money
    const caster = (type as unknown as { caster?: { options?: Record<string, unknown> } }).caster
    if (caster?.options?.money) money.push(path + ".$")
  })
  const transform = (_doc: unknown, ret: Record<string, unknown>) => {
    if (ret._id !== undefined) {
      ret.id = String(ret._id)
      delete ret._id
    }
    delete ret.__v
    for (const p of hidden) unsetPath(ret, p)
    for (const p of money) mapPath(ret, p, (v) => (typeof v === "number" ? v / 100 : v))
    return ret
  }
  schema.set("toJSON", { virtuals: true, versionKey: false, transform })
  schema.set("toObject", { virtuals: true })
}

function mapPath(obj: Record<string, unknown>, path: string, fn: (v: unknown) => unknown) {
  const parts = path.split(".")
  let cur: unknown = obj
  for (let i = 0; i < parts.length - 1; i++) {
    if (cur === null || typeof cur !== "object") return
    cur = (cur as Record<string, unknown>)[parts[i]]
  }
  const last = parts[parts.length - 1]
  if (cur === null || typeof cur !== "object") return
  if (last === "$" && Array.isArray(cur)) {
    cur.forEach((v, i) => ((cur as unknown[])[i] = fn(v)))
    return
  }
  const rec = cur as Record<string, unknown>
  if (last in rec) rec[last] = fn(rec[last])
}

function unsetPath(obj: Record<string, unknown>, path: string) {
  const parts = path.split(".")
  let cur: unknown = obj
  for (let i = 0; i < parts.length - 1; i++) {
    if (cur === null || typeof cur !== "object") return
    cur = (cur as Record<string, unknown>)[parts[i]]
  }
  if (cur && typeof cur === "object") delete (cur as Record<string, unknown>)[parts[parts.length - 1]]
}

mongoose.plugin(serializationPlugin)
mongoose.set("strictQuery", true)
// NoSQL-injection defence is enforced at the request edge (middleware/sanitize.ts rejects "$" / "." keys in body and
// query, bodies are Zod-validated, list filters accept scalar strings only). A global sanitizeFilter would also wrap
// the server's own operators ($in, $exists…) and break legitimate queries, so it is intentionally not enabled.

export async function connectMongo(uri = env.MONGODB_URI) {
  await mongoose.connect(uri, { autoIndex: env.NODE_ENV !== "production", serverSelectionTimeoutMS: 10_000 })
  logger.info("mongo connected")
}

/** Runs fn in a multi-document ACID transaction (requires replica set). Retries transient errors. */
export async function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession()
  try {
    let result!: T
    await session.withTransaction(async () => {
      result = await fn(session)
    }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } })
    return result
  } finally {
    await session.endSession()
  }
}

export const oid = (id: string) => new mongoose.Types.ObjectId(id)
export const isOid = (id: unknown): id is string => typeof id === "string" && mongoose.isValidObjectId(id) && /^[a-f0-9]{24}$/i.test(id)
