"use client"

import { useState } from "react"
import { Flag, Loader2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { StatusBadge } from "@/components/common/status-badge"
import { EmptyState } from "@/components/common/states"
import { Can } from "@/components/common/can"
import { useRiskFlags } from "@/features/admin/shared"
import { dateTime, humanize } from "@/lib/format"
import type { RiskFlag } from "@/types/domain"

export function RiskFlags({ orgType, orgId, flags, permission }: { orgType: "companies" | "buyers"; orgId: string; flags: RiskFlag[]; permission: string }) {
  const { add, resolve } = useRiskFlags(orgType, orgId)
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ severity: "medium" as RiskFlag["severity"], type: "", description: "" })
  return (
    <div className="space-y-3">
      <Can permission={permission}>
        <div className="flex justify-end">
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button size="sm" variant="outline"><Plus /> Add risk flag</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Add risk flag</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1"><Label>Severity</Label><Select value={f.severity} onValueChange={(v) => setF({ ...f, severity: v as RiskFlag["severity"] })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>{["low", "medium", "high"].map((s) => <SelectItem key={s} value={s}>{humanize(s)}</SelectItem>)}</SelectContent></Select></div>
                <div className="space-y-1"><Label htmlFor="ft">Type</Label><Input id="ft" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} placeholder="e.g. Unusual controlled-drug volume" /></div>
                <div className="space-y-1"><Label htmlFor="fd">Details</Label><Textarea id="fd" rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
              </div>
              <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={f.type.length < 3 || f.description.length < 10 || add.isPending} onClick={() => add.mutate(f, { onSuccess: () => { setOpen(false); setF({ severity: "medium", type: "", description: "" }) } })}>{add.isPending && <Loader2 className="animate-spin" />} Add flag</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </Can>
      {flags.length === 0 ? <EmptyState icon={Flag} title="No risk flags" /> : (
        <ul className="space-y-2">
          {flags.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 rounded-lg border p-3 text-sm sm:flex-row sm:items-start">
              <div className="flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">{r.type} <StatusBadge tone={r.severity === "high" ? "danger" : r.severity === "medium" ? "warning" : "neutral"} label={humanize(r.severity)} /> <StatusBadge status={r.status === "open" ? "open" : "resolved"} /></p>
                <p className="text-muted-foreground">{r.description}</p>
                <p className="text-xs text-muted-foreground">Raised by {r.raisedBy.name} · {dateTime(r.createdAt)}</p>
                {r.resolution && <p className="text-xs text-emerald-700">Resolved: {r.resolution}</p>}
              </div>
              {r.status === "open" && <Can permission={permission}><ConfirmDialog title="Resolve flag?" confirmLabel="Resolve" reasonLabel="Resolution notes" onConfirm={(res) => resolve.mutateAsync({ flagId: r.id, resolution: res! })} trigger={<Button size="sm" variant="ghost">Resolve</Button>} /></Can>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
