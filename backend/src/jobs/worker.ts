import { Worker, type Job } from "bullmq"
import mongoose from "mongoose"
import { env } from "../config/env.js"
import { sendMail } from "../integrations/mailer.js"
import { sendSms } from "../integrations/sms.js"
import { logger } from "../lib/logger.js"
import { connectMongo } from "../lib/mongo.js"
import { createRedis, redis } from "../lib/redis.js"
import { deliver } from "../modules/notifications/notify.js"
import { queue, type QueueName } from "./queues.js"
import * as tasks from "./tasks.js"
import { deliverBill, type BillReason } from "../modules/finance/billing.service.js"
import { processProductImport, type ImportJobData } from "../modules/catalog/product.routes.js"

const connection = createRedis()

/** Job handlers by queue → name. Unknown jobs fail loudly (and land in the dead-letter queue). */
const HANDLERS: Partial<Record<QueueName, Record<string, (data: never) => Promise<unknown>>>> = {
  email: { send: (d: { to: string; subject: string; text: string; html?: string }) => sendMail(d.to, d.subject, d.text, d.html) },
  sms: { send: (d: { to: string; text: string }) => sendSms(d.to, d.text) },
  notifications: { deliver: (d: Parameters<typeof deliver>[0]) => deliver(d) },
  imports: { products: (d: ImportJobData) => processProductImport(d) },
  documents: { "invoice-email": (d: { invoiceId: string; reason: BillReason }) => deliverBill(d) },
  maintenance: {
    "expire-reservations": () => tasks.expireReservations(),
    "license-expiry": () => tasks.licenseExpiry(),
    "low-stock": () => tasks.lowStockAlerts(),
    "daily-stock-reports": () => tasks.dailyStockReports(),
    "batch-expiry": () => tasks.batchExpiry(),
    "cancel-unpaid": () => tasks.cancelUnpaidOrders(),
    "complete-delivered": () => tasks.completeDeliveredOrders(),
    "expire-rfqs": () => tasks.expireRfqs(),
    "expire-promotions": () => tasks.expirePromotions(),
  },
  finance: {
    "reverify-pending": () => tasks.reverifyPendingPayments(),
    "generate-settlements": () => tasks.scheduledSettlements(),
    "overdue-invoices": () => tasks.overdueInvoices(),
  },
}

/** Repeatable schedules (cron in Asia/Kathmandu). */
const SCHEDULES: { q: QueueName; name: string; pattern: string }[] = [
  { q: "maintenance", name: "expire-reservations", pattern: "*/2 * * * *" },
  { q: "maintenance", name: "cancel-unpaid", pattern: "*/10 * * * *" },
  { q: "finance", name: "reverify-pending", pattern: "*/5 * * * *" },
  { q: "maintenance", name: "low-stock", pattern: "0 * * * *" },
  { q: "maintenance", name: "daily-stock-reports", pattern: "0 7 * * *" }, // 07:00 Nepal time
  { q: "maintenance", name: "expire-promotions", pattern: "*/15 * * * *" },
  { q: "maintenance", name: "expire-rfqs", pattern: "*/15 * * * *" },
  { q: "maintenance", name: "license-expiry", pattern: "30 6 * * *" },
  { q: "maintenance", name: "batch-expiry", pattern: "0 6 * * *" },
  { q: "maintenance", name: "complete-delivered", pattern: "0 3 * * *" },
  { q: "finance", name: "overdue-invoices", pattern: "0 7 * * *" },
  { q: "finance", name: "generate-settlements", pattern: "0 2 * * 1" },
]

async function main() {
  await connectMongo()
  for (const s of SCHEDULES) await queue(s.q).upsertJobScheduler(`${s.q}:${s.name}`, { pattern: s.pattern, tz: "Asia/Kathmandu" }, { name: s.name, data: {} })
  const workers = (Object.keys(HANDLERS) as QueueName[]).map((q) => {
    const w = new Worker(q, async (job: Job) => {
      const fn = HANDLERS[q]?.[job.name]
      if (!fn) throw new Error(`No handler for ${q}:${job.name}`)
      return fn(job.data as never)
    }, { connection, concurrency: q === "email" || q === "notifications" ? 10 : 2 })
    w.on("failed", async (job, err) => {
      logger.warn({ q, job: job?.name, attempts: job?.attemptsMade, err: err.message }, "job failed")
      if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) await queue("dead-letter").add(`${q}:${job.name}`, { queue: q, name: job.name, data: job.data, error: err.message, failedAt: new Date() }, { removeOnComplete: false })
    })
    return w
  })
  logger.info({ queues: workers.length, schedules: SCHEDULES.length, env: env.NODE_ENV }, "worker started")
  const stop = async () => { await Promise.allSettled(workers.map((w) => w.close())); await Promise.allSettled([mongoose.disconnect(), redis.quit(), connection.quit()]); process.exit(0) }
  process.on("SIGTERM", stop)
  process.on("SIGINT", stop)
}

main().catch((e) => { logger.fatal({ err: e }, "worker failed to start"); process.exit(1) })
