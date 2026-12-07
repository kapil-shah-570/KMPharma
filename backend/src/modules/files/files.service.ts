import crypto from "node:crypto"
import { fileTypeFromBuffer } from "file-type"
import type { Types } from "mongoose"
import { AppError, forbidden, notFound } from "../../lib/errors.js"
import { publicUrl, putObject, signedUrl, storageReady } from "../../integrations/storage.js"
import type { Ctx } from "../../middleware/context.js"
import { FileObject } from "./file.model.js"

const IMG = ["image/png", "image/jpeg", "image/webp"]
const DOC = [...IMG, "application/pdf"]
const SHEET = ["text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/x-cfb"]

/** Purpose → allowed types, size, visibility. Regulatory and financial documents are always private. */
export const PURPOSES: Record<string, { mimes: string[]; maxMb: number; visibility: "public" | "private" }> = {
  product_image: { mimes: IMG, maxMb: 5, visibility: "public" },
  logo: { mimes: IMG, maxMb: 2, visibility: "public" },
  /** Home-page slider images (admin portal only). */
  banner: { mimes: IMG, maxMb: 5, visibility: "public" },
  license: { mimes: DOC, maxMb: 10, visibility: "private" },
  contract: { mimes: [...DOC, "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/x-cfb", "application/zip"], maxMb: 10, visibility: "private" },
  attachment: { mimes: DOC, maxMb: 10, visibility: "private" },
  pod: { mimes: DOC, maxMb: 10, visibility: "private" },
  import: { mimes: [...SHEET, "application/zip"], maxMb: 10, visibility: "private" },
}

export interface FileRef { id: string; url: string; name: string; mimeType: string; size: number }

export async function storeUpload(ctx: Ctx, purpose: string, file: Express.Multer.File) {
  const rule = PURPOSES[purpose]
  if (!rule) throw new AppError("VALIDATION_ERROR", "Unknown upload purpose", [{ field: "purpose", message: "Invalid" }])
  if (file.size > rule.maxMb * 1024 * 1024) throw new AppError("VALIDATION_ERROR", `${file.originalname} exceeds ${rule.maxMb} MB`)
  // Trust magic bytes, not the client-declared mimetype. CSV has no signature → allow only for import with text content.
  const sniffed = await fileTypeFromBuffer(file.buffer)
  let mime = sniffed?.mime ?? (file.originalname.toLowerCase().endsWith(".csv") && purpose === "import" ? "text/csv" : "application/octet-stream")
  if (mime === "application/zip" && file.originalname.toLowerCase().endsWith(".xlsx")) mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  if (!rule.mimes.includes(mime)) throw new AppError("VALIDATION_ERROR", `${file.originalname}: file type not allowed`)
  const safeName = file.originalname.replace(/[^\w.\- ]/g, "_").slice(-120)
  const key = `${ctx.portal}/${ctx.orgId ?? "platform"}/${purpose}/${crypto.randomUUID()}-${safeName}`
  await putObject(rule.visibility, key, file.buffer, mime)
  return FileObject.create({
    orgId: ctx.orgId, uploadedBy: ctx.userId, portal: ctx.portal, purpose, visibility: rule.visibility, key, name: safeName,
    mimeType: mime, size: file.size, sha256: crypto.createHash("sha256").update(file.buffer).digest("hex"),
  })
}

type FileLike = { _id: Types.ObjectId | string; key: string; name: string; mimeType: string; size: number; visibility: string }
export async function toFileRef(f: FileLike): Promise<FileRef> {
  await storageReady
  const url = f.visibility === "public" ? publicUrl(f.key) : await signedUrl(f.key, f.name)
  return { id: String(f._id), url, name: f.name, mimeType: f.mimeType, size: f.size }
}

/**
 * Resolve many file ids to refs (with fresh signed URLs). Missing ids are skipped.
 * Calls issued in the same tick are coalesced into ONE database query (DataLoader-style), so list endpoints that
 * resolve files per row cost one query per page instead of one per row.
 */
let pending: { ids: Set<string>; waiters: ((m: Map<string, FileLike>) => void)[] } | null = null
function loadFiles(ids: string[]): Promise<Map<string, FileLike>> {
  if (!pending) {
    const batch = { ids: new Set<string>(), waiters: [] as ((m: Map<string, FileLike>) => void)[] }
    pending = batch
    queueMicrotask(async () => {
      pending = null
      const files = batch.ids.size ? await FileObject.find({ _id: { $in: [...batch.ids] } }).select("+key").lean() : []
      const m = new Map(files.map((f) => [String(f._id), f as unknown as FileLike]))
      batch.waiters.forEach((w) => w(m))
    })
  }
  const b = pending
  ids.forEach((id) => b.ids.add(id))
  return new Promise((resolve) => b.waiters.push(resolve))
}

export async function fileRefs(ids: (string | Types.ObjectId | undefined | null)[]) {
  const clean = [...new Set(ids.filter(Boolean).map(String))].filter((id) => /^[a-f0-9]{24}$/i.test(id))
  if (!clean.length) return new Map<string, FileRef>()
  const all = await loadFiles(clean)
  const refs = await Promise.all(clean.map((id) => all.get(id)).filter((f): f is FileLike => !!f).map(toFileRef))
  return new Map(refs.map((r) => [r.id, r]))
}

/** Ensures files referenced in a request belong to the caller's organization (prevents attaching others' files). */
export async function assertOwnFiles(ctx: Ctx, ids: string[], purposes?: string[]) {
  if (!ids.length) return
  const files = await FileObject.find({ _id: { $in: ids } }).select("orgId uploadedBy purpose").lean()
  if (files.length !== new Set(ids).size) throw notFound("File")
  for (const f of files) {
    const owned = ctx.orgId ? String(f.orgId) === ctx.orgId : String(f.uploadedBy) === ctx.userId
    if (!owned) throw forbidden("File does not belong to your organization")
    if (purposes && !purposes.includes(f.purpose)) throw new AppError("VALIDATION_ERROR", `File purpose must be ${purposes.join(" or ")}`)
  }
}

/**
 * Shares files with another organization. Only files owned by `ownerOrgId` are ever shared, so an id that slipped past
 * validation (or was stored earlier) can never expose another organization's private document.
 */
export async function shareFiles(ids: (string | Types.ObjectId)[], orgId: string, ownerOrgId: string | Types.ObjectId | undefined) {
  if (!ids.length || !ownerOrgId) return
  await FileObject.updateMany({ _id: { $in: ids }, orgId: ownerOrgId }, { $addToSet: { sharedWithOrgIds: orgId } })
}
