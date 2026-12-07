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
