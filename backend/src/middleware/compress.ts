import { brotliCompressSync, constants, gzipSync } from "node:zlib"
import type { NextFunction, Request, Response } from "express"

/**
 * Response compression with Node's built-in zlib (no extra dependency): Brotli when the client accepts it, else gzip.
 * Applies to buffered text bodies sent through res.send/res.json (JSON, CSV, HTML, JS, SVG) above 1 KB. Streams
 * (file downloads, PDFs, XLSX) are left untouched; they are binary or already compressed.
 * Brotli quality 4 / gzip level 6 keep CPU cost low for dynamic API responses (~4-8x smaller JSON).
 */
const MIN_BYTES = 1024
const COMPRESSIBLE = /^(application\/(json|javascript|xml|.*\+json)|text\/|image\/svg\+xml)/i
/**
 * BREACH defence: responses that carry secrets (tokens, MFA secrets, recovery codes, API keys, webhook secrets) are
 * never compressed, so compressed-size side channels cannot leak them.
 */
const SECRET_PATHS = /\/(auth|api-keys|webhooks)(\/|$)/

function pickEncoding(header: string | undefined): "br" | "gzip" | null {
  if (!header) return null
  // "br;q=1.0, gzip;q=0.8, *;q=0.1" → { br: 1, gzip: 0.8, "*": 0.1 }; q=0 means "not acceptable".
  const q = new Map(header.split(",").map((part) => {
    const [name, ...params] = part.trim().toLowerCase().split(";")
    const qp = params.map((p) => p.trim()).find((p) => p.startsWith("q="))
    return [name.trim(), qp ? Number(qp.slice(2)) || 0 : 1] as const
  }))
  const accepts = (enc: string) => (q.get(enc) ?? 0) > 0
  if (accepts("br")) return "br"
  if (accepts("gzip")) return "gzip"
  return null
}

export function compress(req: Request, res: Response, next: NextFunction) {
  const encoding = pickEncoding(req.get("accept-encoding"))
  res.vary("Accept-Encoding")
  if (!encoding || req.method === "HEAD" || SECRET_PATHS.test(req.originalUrl.split("?")[0])) return next()
  const send = res.send.bind(res)
  res.send = (body?: unknown) => {
    const type = String(res.getHeader("Content-Type") ?? "")
    const buf = typeof body === "string" ? Buffer.from(body) : Buffer.isBuffer(body) ? body : null
    if (!buf || buf.length < MIN_BYTES || res.getHeader("Set-Cookie") || res.getHeader("Content-Encoding") || (type && !COMPRESSIBLE.test(type)) || res.statusCode === 204 || res.statusCode === 304) return send(body as never)
    const out = encoding === "br"
      ? brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 4, [constants.BROTLI_PARAM_SIZE_HINT]: buf.length } })
      : gzipSync(buf, { level: 6 })
    if (!type) res.setHeader("Content-Type", typeof body === "string" ? "text/html; charset=utf-8" : "application/octet-stream")
    res.setHeader("Content-Encoding", encoding)
    res.setHeader("Content-Length", out.length)
    return send(out)
  }
  next()
}
