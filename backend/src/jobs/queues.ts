import { Queue, type JobsOptions } from "bullmq"
import { isTest } from "../config/env.js"
import { createRedis } from "../lib/redis.js"

const connection = isTest ? undefined : createRedis()
const defaults: JobsOptions = { attempts: 5, backoff: { type: "exponential", delay: 5_000 }, removeOnComplete: 1000, removeOnFail: false }

export const QUEUES = ["email", "sms", "notifications", "documents", "imports", "maintenance", "finance", "dead-letter"] as const
export type QueueName = (typeof QUEUES)[number]

const queues = new Map<QueueName, Queue>()
export function queue(name: QueueName) {
  if (!queues.has(name)) queues.set(name, new Queue(name, { connection: connection!, defaultJobOptions: defaults }))
  return queues.get(name)!
}

/** In tests jobs are executed inline by the registered handler, so behaviour is deterministic. */
const inline = new Map<string, (data: unknown) => Promise<unknown>>()
export const registerInline = (q: QueueName, job: string, fn: (data: unknown) => Promise<unknown>) => inline.set(`${q}:${job}`, fn)

export async function enqueue(q: QueueName, job: string, data: unknown, opts?: JobsOptions) {
  if (isTest) {
    const fn = inline.get(`${q}:${job}`)
    if (fn) await fn(data)
    return
  }
  await queue(q).add(job, data, opts)
}
