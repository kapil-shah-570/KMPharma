import { env } from "../config/env.js"
import { logger } from "../lib/logger.js"

/** Pluggable SMS sender. "log" for dev; "http" posts JSON to an SMS aggregator (e.g. Sparrow SMS, Aakash SMS). */
export async function sendSms(to: string, text: string) {
  if (env.SMS_PROVIDER === "log") {
    logger.info({ to, text }, "SMS (log provider)")
    return
  }
  const res = await fetch(env.SMS_API_URL!, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.SMS_API_TOKEN}` },
    body: JSON.stringify({ to, text: text.slice(0, 480) }),
  })
  if (!res.ok) throw new Error(`SMS provider responded ${res.status}`)
}
