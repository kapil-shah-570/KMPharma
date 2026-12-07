"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, ImagePlus, Loader2, Star, Trash2, UploadCloud } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { api } from "@/lib/api/client"
import { errorMessage } from "@/lib/api/errors"
import { cn } from "@/lib/utils"
import type { FileRef } from "@/types/domain"
import { SmartImage } from "@/components/common/smart-image"

const MAX_IMAGES = 10
const MAX_MB = 5
const ACCEPT = ["image/png", "image/jpeg", "image/webp"]

/**
 * Product photo manager for the product form.
 * The first image is the cover shown on marketplace cards; sellers can reorder, set the cover and remove images.
 * Files are validated here for UX (type, size, count) and again on the server, which sniffs the real file type.
 */
export function ProductImagesField({ value, onChange }: { value: FileRef[]; onChange: (files: FileRef[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [pending, setPending] = useState<string[]>([])
  const [dragging, setDragging] = useState(false)
  const left = MAX_IMAGES - value.length

  // Free local preview URLs once they are no longer shown.
  useEffect(() => () => pending.forEach((u) => URL.revokeObjectURL(u)), [pending])

  async function upload(list: FileList | File[] | null) {
    const files = Array.from(list ?? [])
    if (!files.length) return
    const bad = files.find((f) => !ACCEPT.includes(f.type))
    if (bad) return toast.error(`${bad.name}: use a PNG, JPG or WebP image`)
    const big = files.find((f) => f.size > MAX_MB * 1024 * 1024)
    if (big) return toast.error(`${big.name} is larger than ${MAX_MB} MB`)
    if (files.length > left) return toast.error(left ? `You can add ${left} more image(s) (max ${MAX_IMAGES})` : `A product can have up to ${MAX_IMAGES} images`)
    const form = new FormData()
    files.forEach((f) => form.append("files", f))
    form.append("purpose", "product_image")
    setPending(files.map((f) => URL.createObjectURL(f)))
    try {
      setProgress(0)
      const uploaded = await api.upload<FileRef[]>("/uploads", form, setProgress)
      onChange([...value, ...uploaded])
      toast.success(`${uploaded.length} image(s) added`)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setProgress(null)
      setPending([])
      if (inputRef.current) inputRef.current.value = ""
    }
  }

  const move = (from: number, to: number) => {
    if (to < 0 || to >= value.length) return
    const next = [...value]
    const [x] = next.splice(from, 1)
    next.splice(to, 0, x)
    onChange(next)
  }

  return (
    <div className="space-y-3">
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload product images"
        aria-disabled={left <= 0 || progress !== null}
        onClick={() => left > 0 && progress === null && inputRef.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && left > 0 && inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); if (left > 0) void upload(e.dataTransfer.files) }}
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors",
          dragging ? "border-highlight bg-accent" : "border-border hover:border-highlight/60 hover:bg-muted/50",
          (left <= 0 || progress !== null) && "cursor-not-allowed opacity-60",
        )}
      >
        <span className="flex size-11 items-center justify-center rounded-xl bg-brand-50 text-highlight ring-1 ring-brand-100 dark:bg-accent dark:ring-border">
          {progress !== null ? <Loader2 className="size-5 animate-spin" /> : <UploadCloud className="size-5" />}
        </span>
        <span className="text-sm font-semibold text-foreground">{progress !== null ? "Uploading…" : "Drop images here or click to upload"}</span>
        <span className="text-xs text-muted-foreground">PNG, JPG or WebP · up to {MAX_MB} MB each · {value.length}/{MAX_IMAGES} used</span>
        <input ref={inputRef} type="file" hidden multiple accept={ACCEPT.join(",")} onChange={(e) => void upload(e.target.files)} />
      </div>
      {progress !== null && <Progress value={progress} className="h-1.5" />}

      {(value.length > 0 || pending.length > 0) && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
          {value.map((f, i) => (
            <li key={f.id} className={cn("group relative overflow-hidden rounded-xl border bg-gradient-to-b from-brand-50 to-card dark:from-accent/40", i === 0 ? "border-highlight ring-2 ring-highlight/25" : "border-border/70")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <SmartImage src={f.url} alt={f.name} width={240} height={240} sizes="240px" className="aspect-square w-full object-contain p-2" />
              {i === 0 && <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-highlight px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white"><Star className="size-3 fill-current" /> Cover</span>}
              <div className="flex items-center justify-between gap-1 border-t border-border/70 bg-card/95 px-1.5 py-1">
                <div className="flex">
                  <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Move left" disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowLeft className="size-3.5" /></Button>
                  <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Move right" disabled={i === value.length - 1} onClick={() => move(i, i + 1)}><ArrowRight className="size-3.5" /></Button>
                </div>
                <div className="flex">
                  {i !== 0 && <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Set as cover image" title="Set as cover" onClick={() => move(i, 0)}><Star className="size-3.5" /></Button>}
                  <Button type="button" variant="ghost" size="icon" className="size-7 hover:text-destructive" aria-label={`Remove ${f.name}`} onClick={() => onChange(value.filter((x) => x.id !== f.id))}><Trash2 className="size-3.5" /></Button>
                </div>
              </div>
            </li>
          ))}
          {pending.map((u) => (
            <li key={u} className="relative overflow-hidden rounded-xl border border-dashed border-border">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img loading="lazy" decoding="async" src={u} alt="" className="aspect-square w-full object-contain p-2 opacity-50" />
              <span className="absolute inset-0 flex items-center justify-center"><Loader2 className="size-5 animate-spin text-highlight" /></span>
            </li>
          ))}
          {left > 0 && progress === null && value.length > 0 && (
            <li>
              <button type="button" onClick={() => inputRef.current?.click()} className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border text-xs font-medium text-muted-foreground transition-colors hover:border-highlight/60 hover:text-highlight">
                <ImagePlus className="size-5" /> Add more
              </button>
            </li>
          )}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">The <b>cover</b> image appears on marketplace product cards. Use a clear photo of the pack on a plain background; add the strip, vial or label as extra images.</p>
    </div>
  )
}
