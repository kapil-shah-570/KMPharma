import crypto from "node:crypto"
import { Router, type Request, type Response } from "express"
import { localPath, localRoot, signLocal, storageDriver, storageReady, type Visibility } from "../../integrations/storage.js"
import { FileObject } from "./file.model.js"

/**
 * Serves files kept by the local-disk storage driver (development without S3/MinIO).
 *  - /files/public/<key>: public objects (product images, logos), cacheable.
 *  - /files/private/<key>?exp&d&sig: private objects (licenses, contracts) only with a valid, unexpired HMAC link.
 * Content-Type always comes from the sniffed MIME stored at upload, never from the file name, and responses carry
 * nosniff + a sandboxing CSP so an uploaded file can never run as a page.
 */
export const localFilesRouter = Router()

localFilesRouter.get("/:vis/*key", async (req: Request, res: Response) => {
  await storageReady
  const vis = req.params.vis as Visibility
  const key = ([] as string[]).concat((req.params as Record<string, string | string[]>).key ?? []).join("/")
  if (storageDriver() !== "local" || (vis !== "public" && vis !== "private")) return res.sendStatus(404)

  let disposition = "inline"
  if (vis === "private") {
    const exp = Number(req.query.exp), d = String(req.query.d ?? ""), sig = String(req.query.sig ?? "")
    const good = Buffer.from(signLocal(key, exp, d))
    if (!Number.isFinite(exp) || exp < Date.now() / 1000 || sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), good)) return res.sendStatus(403)
    disposition = d
  }
  const meta = await FileObject.findOne({ key, visibility: vis }).select("mimeType").lean()
  if (!meta) return res.sendStatus(404)
  try { localPath(vis, key) } catch { return res.sendStatus(404) }

  res.setHeader("Content-Type", meta.mimeType)
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox")
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin")
  res.setHeader("Content-Disposition", disposition)
  res.setHeader("Cache-Control", vis === "public" ? "public, max-age=31536000, immutable" : "private, no-store")
  // Relative to the visibility root, so the dot-file check applies to the key only (not to ".storage" itself).
  res.sendFile(key, { root: localRoot(vis), dotfiles: "deny" }, (err) => { if (err && !res.headersSent) res.sendStatus(404) })
})
