import { env } from "@/lib/env"

/**
 * Defence in depth for links built from data (supplier websites, tracking URLs, file links, notification links).
 * Allows same-site relative paths and http(s)/mailto/tel; anything else (javascript:, data:, vbscript:, //host) → undefined.
 */
export function safeHref(value?: string | null): string | undefined {
  if (!value) return undefined
  const v = value.trim()
  if (v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\")) return v
  try {
    const u = new URL(v)
    return ["http:", "https:", "mailto:", "tel:"].includes(u.protocol) ? u.toString() : undefined
  } catch {
    return undefined
  }
}

/** Redirect targets after login: same-site paths only (blocks //evil.com and /\evil.com open redirects). */
export function safeNextPath(next: string | null | undefined, fallback: string): string {
  if (!next) return fallback
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || /[\r\n\t]/.test(next)) return fallback
  return next
}

/**
 * Payment hand-off URLs returned by the API: https anywhere, or plain http only to the API's own origin (local
 * development, where the API runs on http://localhost). Anything else is never navigated to.
 */
export function isPaymentRedirect(url?: string | null): url is string {
  if (!url || typeof window === "undefined") return false
  try {
    const u = new URL(url)
    if (u.protocol === "https:") return true
    return u.protocol === "http:" && u.origin === new URL(env.apiUrl, window.location.origin).origin
  } catch {
    return false
  }
}
