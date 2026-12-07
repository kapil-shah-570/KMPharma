/**
 * Builds every index declared in the schemas (production runs with autoIndex off, so run this after each deploy):
 *   npm run db:indexes
 * Uses createIndexes(): it only ADDS missing indexes and never drops existing ones.
 */
import mongoose from "mongoose"
import "../app.js" // registers every model
import { connectMongo } from "../lib/mongo.js"
import { logger } from "../lib/logger.js"

await connectMongo()
for (const [name, model] of Object.entries(mongoose.models)) {
  await model.createIndexes()
  logger.info({ model: name }, "indexes ensured")
}
await mongoose.disconnect()
process.exit(0)
