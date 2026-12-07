import type { NextConfig } from "next"

const isProd = process.env.NODE_ENV === "production"
const origin = (u?: string) => {
  try { return u ? new URL(u).origin : "" } catch { return "" }
}
const api = origin(process.env.NEXT_PUBLIC_API_URL)
const socket = origin(process.env.NEXT_PUBLIC_SOCKET_URL)
const wsOf = (o: string) => o.replace(/^http/, "ws")
const files = origin(process.env.NEXT_PUBLIC_FILES_URL)
// Optional CDN for static assets (JS, CSS, fonts), e.g. CDN_URL=https://cdn.example.com/buyer. Unset = served by Next.
const cdnUrl = process.env.CDN_URL?.replace(/\/$/, "") || undefined
const cdn = origin(cdnUrl)

// Hosts whose images Next may optimize (AVIF/WebP, resized per screen): the API (local file storage), the public
// file bucket/CDN, plus any extra comma-separated origins in NEXT_PUBLIC_IMAGE_HOSTS. Keep in sync with SmartImage.
const imageOrigins = [...new Set([api, files, ...(process.env.NEXT_PUBLIC_IMAGE_HOSTS ?? "").split(",").map((h) => origin(h.trim()))].filter(Boolean))]
const remotePatterns = imageOrigins.map((o) => {
  const u = new URL(o)
  return { protocol: u.protocol.replace(":", "") as "http" | "https", hostname: u.hostname, port: u.port, pathname: "/**" }
})

/** Defence-in-depth headers. The API enforces authorization; these limit what a compromised page could do. */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${cdn ? ` ${cdn}` : ""}${isProd ? "" : " 'unsafe-eval'"}`,
  `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com${cdn ? ` ${cdn}` : ""}`,
  `font-src 'self' data: https://fonts.gstatic.com${cdn ? ` ${cdn}` : ""}`,
  `img-src 'self' data: blob: ${[api, files, cdn, ...imageOrigins].filter(Boolean).join(" ")} https:${isProd ? "" : " http://localhost:*"}`,
  `connect-src 'self' ${[api, socket, socket && wsOf(socket)].filter(Boolean).join(" ")}${isProd ? "" : " ws: http://localhost:*"}`,
  `frame-src 'self' https:${isProd ? "" : " http://localhost:*"}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https:",
  "object-src 'none'",
  ...(isProd ? ["upgrade-insecure-requests"] : []),
].join("; ")

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // geolocation=(self): logistics staff can share a shipment's live position from this portal.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), payment=(), usb=(), interest-cohort=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isProd ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }] : []),
]

const nextConfig: NextConfig = {
  // Production builds go to .next-prod so `npm run build` never clobbers a running `next dev` (which uses .next).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  reactStrictMode: true,
  // gzip for HTML/JSON served by Next. Static assets get Brotli from the CDN / reverse proxy (see README).
  compress: true,
  assetPrefix: cdnUrl,
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns,
    minimumCacheTTL: 60 * 60 * 24 * 7,
  },
  // Tree-shake large icon/chart/date libraries per import: smaller bundles and faster dev compiles.
  experimental: { optimizePackageImports: ["lucide-react", "recharts", "date-fns", "radix-ui"] },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }]
  },
}

export default nextConfig
