import { lookup } from "node:dns/promises"
import net from "node:net"
import { z } from "zod"

/**
 * URL safety helpers.
 * - zHttpUrl / zHttpsUrl: only http(s) URLs (blocks javascript:, data:, vbscript: … that lead to stored XSS in hrefs).
 * - assertPublicUrl: SSRF guard. Parses with the WHATWG URL parser (which normalizes tricks like 0x7f000001,
 *   2130706433, 127.1 and [::ffff:127.0.0.1]), rejects private/loopback/link-local/metadata ranges, and resolves DNS
 *   so hostnames pointing at internal addresses are rejected too. Call it again right before every outbound request
 *   (DNS can change between validation and use).
 */

const PRIVATE_V4: [number, number][] = [
  [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8], [0xa9fe0000, 16], [0xac100000, 12],
  [0xc0000000, 24], [0xc0000200, 24], [0xc0a80000, 16], [0xc6120000, 15], [0xc6336400, 24], [0xcb007100, 24],
  [0xe0000000, 4], [0xf0000000, 4],
]
const v4ToInt = (ip: string) => ip.split(".").reduce((a, o) => (a << 8) + Number(o), 0) >>> 0

export function isPrivateIp(ip: string): boolean {
  const addr = ip.replace(/^\[|\]$/g, "").toLowerCase()
  if (net.isIPv4(addr)) {
    const n = v4ToInt(addr)
    return PRIVATE_V4.some(([base, bits]) => (n >>> (32 - bits)) === (base >>> (32 - bits)))
  }
  if (net.isIPv6(addr)) {
    if (addr === "::" || addr === "::1") return true
    // IPv4-mapped / translated forms (::ffff:a.b.c.d or ::ffff:7f00:1)
    const mapped = addr.match(/^::ffff:(?:0:)?(\d+\.\d+\.\d+\.\d+)$/) ?? null
    if (mapped) return isPrivateIp(mapped[1])
    const hexMapped = addr.match(/^::ffff:(?:0:)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
    if (hexMapped) { const hi = parseInt(hexMapped[1], 16), lo = parseInt(hexMapped[2], 16); return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`) }
    return /^(fc|fd)/.test(addr) || /^fe[89ab]/.test(addr) || /^ff/.test(addr) || addr.startsWith("64:ff9b:") || addr.startsWith("2001:db8")
  }
  return false
}

const BLOCKED_HOSTS = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain)\.?$/i

export function isSafeHttpUrl(value: string, { httpsOnly = false } = {}) {
  try {
    const u = new URL(value)
    return u.protocol === "https:" || (!httpsOnly && u.protocol === "http:")
  } catch { return false }
}

/** Syntactic SSRF check (no DNS): usable inside Zod refinements. */
export function isPublicUrlSyntax(value: string) {
  try {
    const u = new URL(value)
    if (u.protocol !== "https:") return false
    if (u.username || u.password) return false
    const host = u.hostname.replace(/\.$/, "")
    if (!host || BLOCKED_HOSTS.test(host)) return false
    if (net.isIP(host.replace(/^\[|\]$/g, ""))) return !isPrivateIp(host)
    return host.includes(".")
  } catch { return false }
}

/** Full SSRF check including DNS resolution of every address the host resolves to. */
export async function assertPublicUrl(value: string) {
  if (!isPublicUrlSyntax(value)) throw new Error("URL must be a public https address")
  const host = new URL(value).hostname.replace(/^\[|\]$/g, "")
  if (net.isIP(host)) return
  const addrs = await lookup(host, { all: true, verbatim: true }).catch(() => [])
  if (!addrs.length) throw new Error("URL host does not resolve")
  if (addrs.some((a) => isPrivateIp(a.address))) throw new Error("URL resolves to a private address")
}

export const zHttpUrl = z.string().trim().max(2000).refine((v) => isSafeHttpUrl(v), "Must be an http(s) URL")
export const zHttpsUrl = z.string().trim().max(2000).refine((v) => isSafeHttpUrl(v, { httpsOnly: true }), "Must be an https URL")
export const zPublicHttpsUrl = z.string().trim().max(2000).refine(isPublicUrlSyntax, "Must be a public https URL (private, loopback and internal addresses are not allowed)")
