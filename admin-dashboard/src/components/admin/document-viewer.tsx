"use client"

import { useState } from "react"
import { Eye, Loader2, Lock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ErrorState } from "@/components/common/states"
import { getDocumentUrl } from "@/features/admin/shared"
import { PERMISSIONS } from "@/lib/permissions"
import { useCan } from "@/stores/auth-store"

/** Previews regulatory/financial documents via an expiring signed URL. Never links to raw storage. */
export function DocumentViewer({ fileId, name, mimeType, label = "View" }: { fileId: string; name: string; mimeType: string; label?: string }) {
  const can = useCan()
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<{ url?: string; watermark?: string; error?: unknown; loading: boolean }>({ loading: false })

  if (!can(PERMISSIONS.documentsView)) return <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Lock className="size-3" /> Restricted</span>

  async function openDoc() {
    setOpen(true)
    setState({ loading: true })
    try {
      const r = await getDocumentUrl(fileId)
      setState({ url: r.url, watermark: r.watermark, loading: false })
    } catch (e) {
      setState({ error: e, loading: false })
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={openDoc}><Eye /> {label}</Button>
      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setState({ loading: false }) }}>
        <DialogContent className="flex h-[90vh] max-w-5xl flex-col sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle className="truncate">{name}</DialogTitle>
            <DialogDescription className="flex items-center gap-1"><Lock className="size-3" /> Confidential. This view is logged{state.watermark ? ` · ${state.watermark}` : ""}. Do not download or share outside the compliance process.</DialogDescription>
          </DialogHeader>
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-md border bg-muted/40">
            {state.loading && <div className="flex h-full items-center justify-center"><Loader2 className="animate-spin text-muted-foreground" /></div>}
            {!!state.error && <ErrorState error={state.error} onRetry={openDoc} />}
            {state.url && /^https:\/\//.test(state.url) && (mimeType.startsWith("image/") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img loading="lazy" decoding="async" src={state.url} alt={name} className="mx-auto h-full object-contain" />
            ) : (
              <iframe src={state.url} title={name} className="size-full" sandbox="allow-same-origin" referrerPolicy="no-referrer" />
            ))}
            {state.watermark && <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center text-4xl font-bold text-foreground/5 [transform:rotate(-24deg)]">{state.watermark}</div>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
