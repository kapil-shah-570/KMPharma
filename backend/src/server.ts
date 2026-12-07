import { createServer } from "node:http"
import mongoose from "mongoose"
import { createApp } from "./app.js"
import { env } from "./config/env.js"
import { logger } from "./lib/logger.js"
import { connectMongo } from "./lib/mongo.js"
import { redis } from "./lib/redis.js"
import { attachSockets } from "./sockets/io.js"

async function main() {
  await connectMongo()
  const app = createApp()
  const server = createServer(app)
  attachSockets(server)
  server.headersTimeout = 65_000
  server.requestTimeout = 60_000
  server.listen(env.PORT, () => logger.info({ port: env.PORT, prefix: env.API_PREFIX }, "API listening"))

  const shutdown = (signal: string) => {
    logger.info({ signal }, "shutting down")
    server.close(async () => {
      await Promise.allSettled([mongoose.disconnect(), redis.quit()])
      process.exit(0)
    })
    setTimeout(() => process.exit(1), 15_000).unref()
  }
  process.on("SIGTERM", () => shutdown("SIGTERM"))
  process.on("SIGINT", () => shutdown("SIGINT"))
  process.on("unhandledRejection", (e) => logger.error({ err: e }, "unhandledRejection"))
}

main().catch((e) => {
  logger.fatal({ err: e }, "failed to start")
  process.exit(1)
})
