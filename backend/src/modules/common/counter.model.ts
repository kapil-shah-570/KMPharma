// Must come first: registers the global serialization plugin (id, money, private fields) before schemas compile.
import "../../lib/mongo.js"
import mongoose, { Schema, type ClientSession } from "mongoose"

const CounterSchema = new Schema({ _id: String, seq: { type: Number, default: 0 } })
export const Counter = mongoose.model("Counter", CounterSchema)

/** Atomic, gap-tolerant sequence numbers: e.g. nextNumber("ORD") → ORD-2026-000123 */
export async function nextNumber(prefix: string, session?: ClientSession) {
  const year = new Date().getFullYear()
  const key = `${prefix}-${year}`
  const c = await Counter.findOneAndUpdate({ _id: key }, { $inc: { seq: 1 } }, { upsert: true, new: true, session })
  return `${prefix}-${year}-${String(c.seq).padStart(6, "0")}`
}
