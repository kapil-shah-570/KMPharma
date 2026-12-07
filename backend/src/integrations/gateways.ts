import { env, isTest } from "../config/env.js"
import { hmacSha256Base64, safeEqual } from "../lib/crypto.js"
import { logger } from "../lib/logger.js"

/* ------------------------------- eSewa ePay v2 ------------------------------- */
const ESEWA_FORM = () => env.ESEWA_FORM_URL || "https://rc-epay.esewa.com.np/api/epay/main/v2/form"
const ESEWA_STATUS = () => env.ESEWA_STATUS_URL || "https://rc.esewa.com.np/api/epay/transaction/status/"

export const esewaSign = (fields: Record<string, string>, names: string[]) =>
  hmacSha256Base64(env.ESEWA_SECRET_KEY, names.map((n) => `${n}=${fields[n]}`).join(","))

/** Builds the auto-submitting form the browser posts to eSewa. Amounts in major units with 2 decimals. */
export function esewaForm(p: { reference: string; amountMinor: number; successUrl: string; failureUrl: string }) {
  const total = (p.amountMinor / 100).toFixed(2)
  const fields: Record<string, string> = {
    amount: total, tax_amount: "0", product_service_charge: "0", product_delivery_charge: "0", total_amount: total,
    transaction_uuid: p.reference, product_code: env.ESEWA_PRODUCT_CODE, success_url: p.successUrl, failure_url: p.failureUrl,
    signed_field_names: "total_amount,transaction_uuid,product_code",
  }
  fields.signature = esewaSign(fields, fields.signed_field_names.split(","))
  return { action: ESEWA_FORM(), fields }
}

export interface EsewaCallback { transaction_code: string; status: string; total_amount: string; transaction_uuid: string; product_code: string; signed_field_names: string; signature: string }

/** Verifies the HMAC on the success redirect payload (base64 JSON in `data`). Returns the parsed payload or null. */
export function esewaVerifyCallback(data: string): EsewaCallback | null {
  try {
    const json = JSON.parse(Buffer.from(data, "base64").toString("utf8")) as EsewaCallback & Record<string, string>
    const names = String(json.signed_field_names ?? "").split(",").filter(Boolean)
    if (!names.includes("transaction_uuid") || !names.includes("total_amount")) return null
    const expected = esewaSign(json, names)
    return safeEqual(expected, String(json.signature ?? "")) ? json : null
  } catch {
    return null
  }
}

/** Server-to-server status check: the only source of truth for "paid". */
export async function esewaStatus(reference: string, amountMinor: number): Promise<{ status: string; refId?: string; raw: unknown }> {
  const url = `${ESEWA_STATUS()}?product_code=${encodeURIComponent(env.ESEWA_PRODUCT_CODE)}&total_amount=${(amountMinor / 100).toFixed(2)}&transaction_uuid=${encodeURIComponent(reference)}`
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  const raw = (await res.json().catch(() => ({}))) as { status?: string; ref_id?: string }
  return { status: raw.status ?? "UNKNOWN", refId: raw.ref_id ?? undefined, raw }
}

/* ------------------------------- Khalti ePayment v2 ------------------------------- */
const khaltiHeaders = () => ({ Authorization: `Key ${env.KHALTI_SECRET_KEY}`, "Content-Type": "application/json" })

export async function khaltiInitiate(p: { reference: string; amountMinor: number; returnUrl: string; websiteUrl: string; name: string; customer: { name: string; email?: string; phone?: string } }) {
  const res = await fetch(`${env.KHALTI_BASE_URL}/epayment/initiate/`, {
    method: "POST", headers: khaltiHeaders(), signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({ return_url: p.returnUrl, website_url: p.websiteUrl, amount: p.amountMinor, purchase_order_id: p.reference, purchase_order_name: p.name, customer_info: p.customer }),
  })
  const raw = (await res.json().catch(() => ({}))) as { pidx?: string; payment_url?: string }
  if (!res.ok || !raw.pidx || !raw.payment_url) {
    logger.warn({ status: res.status, raw }, "khalti initiate failed")
    throw new Error("Could not start Khalti payment")
  }
  return { pidx: raw.pidx, paymentUrl: raw.payment_url }
}

export async function khaltiLookup(pidx: string): Promise<{ status: string; totalAmount: number; transactionId?: string; raw: unknown }> {
  const res = await fetch(`${env.KHALTI_BASE_URL}/epayment/lookup/`, { method: "POST", headers: khaltiHeaders(), body: JSON.stringify({ pidx }), signal: AbortSignal.timeout(15_000) })
  const raw = (await res.json().catch(() => ({}))) as { status?: string; total_amount?: number; transaction_id?: string }
  return { status: raw.status ?? "Unknown", totalAmount: Number(raw.total_amount ?? 0), transactionId: raw.transaction_id ?? undefined, raw }
}

/** Test hook: lets tests stub gateway verification without network. */
export const gatewayTestDoubles: { esewaStatus?: typeof esewaStatus; khaltiLookup?: typeof khaltiLookup; khaltiInitiate?: typeof khaltiInitiate } = {}
export const gw = {
  esewaStatus: (...a: Parameters<typeof esewaStatus>) => (isTest && gatewayTestDoubles.esewaStatus ? gatewayTestDoubles.esewaStatus(...a) : esewaStatus(...a)),
  khaltiLookup: (...a: Parameters<typeof khaltiLookup>) => (isTest && gatewayTestDoubles.khaltiLookup ? gatewayTestDoubles.khaltiLookup(...a) : khaltiLookup(...a)),
  khaltiInitiate: (...a: Parameters<typeof khaltiInitiate>) => (isTest && gatewayTestDoubles.khaltiInitiate ? gatewayTestDoubles.khaltiInitiate(...a) : khaltiInitiate(...a)),
}
