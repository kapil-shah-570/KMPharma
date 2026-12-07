import { createRequire } from "node:module"
import { Redis } from "ioredis"
import { env, isTest } from "../config/env.js"
import { logger } from "./logger.js"

/** Tests run against an in-memory Redis (ioredis-mock) so the suite needs no external services. */
function make(): Redis {
  if (isTest) {
    const RedisMock = createRequire(import.meta.url)("ioredis-mock") as new () => Redis
    return new RedisMock()
  }
  return new Redis(env.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: false })
}

export const redis = make()
redis.on("error", (e) => logger.error({ err: e }, "redis error"))

/** Separate connection factory for BullMQ (requires maxRetriesPerRequest=null). */
export const createRedis = () => new Redis(env.REDIS_URL, { maxRetriesPerRequest: null })
