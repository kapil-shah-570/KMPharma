"use client"

import { safeHref } from "@/lib/safe-url"
import { useRef, useState } from "react"
import { FileText, Loader2, UploadCloud, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { api } from "@/lib/api/client"
import { errorMessage } from "@/lib/api/errors"
import { fileSize } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { FileRef } from "@/types/domain"

interface FileUploadProps {
  value: FileRef[]
  onChange: (files: FileRef[]) => void
  accept?: string
  multiple?: boolean
  maxSizeMb?: number
  /** Upload purpose; backend chooses storage bucket/folder and validation. */
  purpose: "product_image" | "license" | "contract" | "attachment" | "logo" | "pod" | "import" | "banner"
  label?: string
  className?: string
}

/** Uploads to POST /uploads (backend streams to Cloudinary/S3) and returns FileRefs. */
export function FileUpload({ value, onChange, accept, multiple = true, maxSizeMb = 10, purpose, label, className }: FileUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)

  async function handleFiles(list: FileList | null) {
    if (!list?.length) return
    const files = Array.from(list)
    const tooBig = files.find((f) => f.size > maxSizeMb * 1024 * 1024)
    if (tooBig) return toast.error(`${tooBig.name} exceeds ${maxSizeMb} MB`)
    const form = new FormData()
    files.forEach((f) => form.append("files", f))
    form.append("purpose", purpose)
    try {
      setProgress(0)
      const uploaded = await api.upload<FileRef[]>("/uploads", form, setProgress)
      onChange(multiple ? [...value, ...uploaded] : uploaded.slice(0, 1))
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setProgress(null)
      if (inputRef.current) inputRef.current.value = ""
    }
  }

  return (
    <div className={cn("space-y-2", className)}>
      <div
        role="button"
        tabIndex={0}
        aria-label={label ?? "Upload files"}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files) }}
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-4 py-6 text-center text-sm transition-colors",
          dragging ? "border-primary bg-accent" : "hover:bg-muted/50",
        )}
      >
        {progress !== null ? <Loader2 className="size-5 animate-spin text-primary" /> : <UploadCloud className="size-5 text-primary" />}
        <span className="font-medium">{label ?? "Click or drag files to upload"}</span>
        <span className="text-xs text-muted-foreground">Max {maxSizeMb} MB{accept ? ` · ${accept}` : ""}</span>
        <input ref={inputRef} type="file" hidden accept={accept} multiple={multiple} onChange={(e) => handleFiles(e.target.files)} />
      </div>
      {progress !== null && <Progress value={progress} className="h-1.5" />}
      {value.length > 0 && (
        <ul className="space-y-1.5">
          {value.map((f) => (
            <li key={f.id} className="flex items-center gap-2 rounded-md border px-2 py-1.5 text-sm">
              {f.mimeType.startsWith("image/") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img loading="lazy" decoding="async" src={f.url} alt="" className="size-8 rounded object-cover" />
              ) : (
                <FileText className="size-4 text-muted-foreground" />
              )}
              <a href={safeHref(f.url) ?? "#"} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:underline">{f.name}</a>
              <span className="text-xs text-muted-foreground">{fileSize(f.size)}</span>
              <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`Remove ${f.name}`} onClick={() => onChange(value.filter((x) => x.id !== f.id))}>
                <X className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
