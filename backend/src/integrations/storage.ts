import crypto from "node:crypto"
import fs from "node:fs/promises"
import net from "node:net"
import path from "node:path"
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"
import { env, isProd, isTest } from "../config/env.js"
import { logger } from "../lib/logger.js"

/**
 * Object storage.
 *  - "s3": S3 / MinIO (production, or local Docker).
 *  - "local": files on disk under LOCAL_STORAGE_DIR, served by the API (/files/...). Development only: used
 *    automatically when STORAGE_DRIVER=auto and the S3 endpoint is unreachable (e.g. Docker is not running).
 *    Public files are served by key; private files only through short-lived HMAC-signed links.
 *  - tests: in-memory map (no network).
 */

const memory = new Map<string, Buffer>()

export const s3 = new S3Client({
  region: env.S3_REGION,
  endpoint: env.S3_ENDPOINT || undefined,
  forcePathStyle: env.S3_FORCE_PATH_STYLE,
  credentials: env.S3_ACCESS_KEY_ID ? { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY } : undefined,
})

export type Visibility = "public" | "private"
const bucket = (v: Visibility) => (v === "public" ? env.S3_BUCKET_PUBLIC : env.S3_BUCKET_PRIVATE)

/* ------------------------------- driver selection ------------------------------- */
function reachable(endpoint: string, timeoutMs = 800) {
  return new Promise<boolean>((resolve) => {
    let u: URL
    try { u = new URL(endpoint) } catch { return resolve(false) }
    const sock = net.connect({ host: u.hostname, port: Number(u.port) || (u.protocol === "https:" ? 443 : 80) })
    const done = (ok: boolean) => { sock.destroy(); resolve(ok) }
    sock.setTimeout(timeoutMs, () => done(false))
    sock.once("connect", () => done(true))
    sock.once("error", () => done(false))
  })
}

const storageRoot = () => path.resolve(env.LOCAL_STORAGE_DIR)
/** Directory holding objects of one visibility for the local driver. */
export const localRoot = (v: Visibility) => path.join(storageRoot(), v)
let driver: "s3" | "local" | "memory" = isTest ? "memory" : env.STORAGE_DRIVER === "local" ? "local" : "s3"
export const storageReady: Promise<void> = (async () => {
  if (isTest || env.STORAGE_DRIVER !== "auto" || isProd) return
  if (!env.S3_ENDPOINT || !(await reachable(env.S3_ENDPOINT))) {
    driver = "local"
    logger.warn({ dir: storageRoot() }, "S3/MinIO not reachable: storing uploads on local disk (development only)")
  }
})()
if (isProd && env.STORAGE_DRIVER === "local") logger.warn("STORAGE_DRIVER=local in production: use S3 for durability and scale")

export const storageDriver = () => driver

/* ------------------------------- local disk helpers ------------------------------- */
const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,400}$/
/** Resolves a storage key to a path inside the storage root. Rejects traversal (`..`, absolute paths, odd chars). */
export function localPath(v: Visibility, key: string) {
  if (!KEY_RE.test(key) || key.split("/").some((s) => s === ".." || s === "." || s === "")) throw new Error("Invalid storage key")
  const base = localRoot(v)
  const p = path.resolve(base, key)
  if (!p.startsWith(base + path.sep)) throw new Error("Invalid storage key")
  return p
}
const fileSecret = () => crypto.createHash("sha256").update(`kmp-files:${env.JWT_ACCESS_SECRET}`).digest()
export const signLocal = (key: string, exp: number, disposition: string) => crypto.createHmac("sha256", fileSecret()).update(`${key}\n${exp}\n${disposition}`).digest("base64url")
const apiBase = () => env.API_PUBLIC_URL.replace(/\/$/, "")

/* ------------------------------- operations ------------------------------- */
export async function putObject(v: Visibility, key: string, body: Buffer, contentType: string) {
  await storageReady
  if (driver === "memory") { memory.set(key, body); return }
  if (driver === "local") {
    const p = localPath(v, key)
    await fs.mkdir(path.dirname(p), { recursive: true })
    await fs.writeFile(p, body, { flag: "wx" }) // keys are random UUIDs: never overwrite
    return
  }
  await s3.send(new PutObjectCommand({
    Bucket: bucket(v), Key: key, Body: body, ContentType: contentType,
    ServerSideEncryption: v === "private" ? "AES256" : undefined,
    CacheControl: v === "public" ? "public, max-age=31536000, immutable" : "private, no-store",
  }))
}

/** URL of a public object. Call after `await storageReady` (toFileRef does). */
export const publicUrl = (key: string) =>
  driver === "local" ? `${apiBase()}/files/public/${key}` : `${env.S3_PUBLIC_BASE_URL.replace(/\/$/, "")}/${key}`

/** Short-lived download URL for private objects; forces attachment for non-previewable types. */
export async function signedUrl(key: string, filename: string, inline = true) {
  await storageReady
  if (driver === "memory") return `https://signed.test/${key}?exp=${env.SIGNED_URL_TTL_SECONDS}`
  const disposition = `${inline ? "inline" : "attachment"}; filename="${filename.replace(/[^\w.\- ]/g, "_")}"`
  if (driver === "local") {
    const exp = Math.floor(Date.now() / 1000) + env.SIGNED_URL_TTL_SECONDS
    const q = new URLSearchParams({ exp: String(exp), d: disposition, sig: signLocal(key, exp, disposition) })
    return `${apiBase()}/files/private/${key}?${q}`
  }
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: env.S3_BUCKET_PRIVATE, Key: key, ResponseContentDisposition: disposition }), { expiresIn: env.SIGNED_URL_TTL_SECONDS })
}

/** Reads an object (imports, server-side processing). */
export async function getObject(key: string, v: Visibility = "private"): Promise<Buffer> {
  await storageReady
  if (driver === "memory") { const b = memory.get(key); if (!b) throw new Error("Object not found"); return b }
  if (driver === "local") return fs.readFile(localPath(v, key))
  const out = await s3.send(new GetObjectCommand({ Bucket: bucket(v), Key: key }))
  return Buffer.from(await out.Body!.transformToByteArray())
}
