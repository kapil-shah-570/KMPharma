import mongoose from "mongoose"
import { afterAll, beforeAll, beforeEach } from "vitest"

beforeAll(async () => {
  const uri = process.env.TEST_MONGO_URI
  if (!uri) throw new Error("TEST_MONGO_URI missing (global setup failed)")
  if (mongoose.connection.readyState === 0) await mongoose.connect(uri)
  // Ensure indexes exist before tests that rely on unique constraints.
  await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes().catch(() => undefined)))
})

beforeEach(async () => {
  const { redis } = await import("../src/lib/redis.js")
  await redis.flushall()
})

afterAll(async () => {
  await mongoose.connection.dropDatabase().catch(() => undefined)
  await mongoose.disconnect()
})
