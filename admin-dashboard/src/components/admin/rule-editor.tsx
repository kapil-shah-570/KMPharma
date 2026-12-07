"use client"

import { useState } from "react"
import { format } from "date-fns"
import { Loader2, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useSaveRule } from "@/features/admin/compliance"
import { BUYER_TYPE_LABELS } from "@/lib/permissions"
import { humanize } from "@/lib/format"
import type { RegulatoryRule } from "@/types/domain"

const CLASSES = ["otc", "prescription", "controlled", "narcotic"] as const
const BUYER_TYPES = Object.keys(BUYER_TYPE_LABELS)
const LICENSE_TYPES = ["business_license", "pharmacy_license", "institutional_license", "wholesale_license", "narcotic_license"]

type Cfg = Record<string, unknown>

function Matrix({ cfg, set }: { cfg: Cfg; set: (c: Cfg) => void }) {
  const m = (cfg.matrix ?? {}) as Record<string, Record<string, boolean>>
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50"><tr><th className="p-2 text-left">Buyer type</th>{CLASSES.map((c) => <th key={c} className="p-2 text-center">{humanize(c)}</th>)}</tr></thead>
        <tbody>{BUYER_TYPES.map((bt) => (
          <tr key={bt} className="border-t"><td className="p-2">{BUYER_TYPE_LABELS[bt]}</td>
            {CLASSES.map((c) => <td key={c} className="p-2 text-center"><Checkbox aria-label={`${BUYER_TYPE_LABELS[bt]} may buy ${c}`} checked={!!m[bt]?.[c]} onCheckedChange={(v) => set({ ...cfg, matrix: { ...m, [bt]: { ...m[bt], [c]: !!v } } })} /></td>)}
          </tr>
        ))}</tbody>
      </table>
      <p className="p-2 text-xs text-muted-foreground">A tick allows the class only when the buyer also holds the required verified license.</p>
    </div>
  )
}

function Limits({ cfg, set }: { cfg: Cfg; set: (c: Cfg) => void }) {
  const rows = (cfg.limits ?? []) as { prescriptionClass: string; buyerType: string; period: string; maxUnits: number }[]
  const upd = (i: number, p: Partial<(typeof rows)[number]>) => set({ ...cfg, limits: rows.map((r, j) => (j === i ? { ...r, ...p } : r)) })
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1fr_120px_auto]">
          <Select value={r.prescriptionClass} onValueChange={(v) => upd(i, { prescriptionClass: v })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>{CLASSES.map((c) => <SelectItem key={c} value={c}>{humanize(c)}</SelectItem>)}</SelectContent></Select>
          <Select value={r.buyerType} onValueChange={(v) => upd(i, { buyerType: v })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All buyer types</SelectItem>{BUYER_TYPES.map((b) => <SelectItem key={b} value={b}>{BUYER_TYPE_LABELS[b]}</SelectItem>)}</SelectContent></Select>
          <Select value={r.period} onValueChange={(v) => upd(i, { period: v })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="order">Per order</SelectItem><SelectItem value="month">Per month</SelectItem></SelectContent></Select>
          <Input type="number" min={1} aria-label="Max units" value={r.maxUnits} onChange={(e) => upd(i, { maxUnits: Number(e.target.value) })} />
          <Button variant="ghost" size="icon" aria-label="Remove" onClick={() => set({ ...cfg, limits: rows.filter((_, j) => j !== i) })}><Trash2 /></Button>
        </div>
      ))}
      <Button variant="outline" size="sm" onClick={() => set({ ...cfg, limits: [...rows, { prescriptionClass: "controlled", buyerType: "all", period: "month", maxUnits: 1000 }] })}><Plus /> Add limit</Button>
    </div>
  )
}

function Required({ cfg, set }: { cfg: Cfg; set: (c: Cfg) => void }) {
  const req = (cfg.requirements ?? {}) as Record<string, string[]>
  return (
    <div className="space-y-2">
      {BUYER_TYPES.map((bt) => (
        <div key={bt} className="rounded-lg border p-3">
          <p className="mb-2 text-sm font-medium">{BUYER_TYPE_LABELS[bt]}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-2">{LICENSE_TYPES.map((l) => <label key={l} className="flex items-center gap-2 text-xs"><Checkbox checked={(req[bt] ?? []).includes(l)} onCheckedChange={(v) => set({ ...cfg, requirements: { ...req, [bt]: v ? [...(req[bt] ?? []), l] : (req[bt] ?? []).filter((x) => x !== l) } })} /> {humanize(l)}</label>)}</div>
        </div>
      ))}
    </div>
  )
}

function Numbers({ cfg, set }: { cfg: Cfg; set: (c: Cfg) => void }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {Object.entries(cfg).map(([k, v]) => (
        <div key={k} className="space-y-1">
          <Label htmlFor={k}>{humanize(k.replace(/([A-Z])/g, "_$1").toLowerCase())}</Label>
          {typeof v === "boolean" ? <div className="pt-1"><Switch id={k} checked={v} onCheckedChange={(c) => set({ ...cfg, [k]: c })} /></div>
            : Array.isArray(v) ? <Input id={k} value={v.join(", ")} onChange={(e) => set({ ...cfg, [k]: e.target.value.split(",").map((x) => Number(x.trim())).filter((x) => !Number.isNaN(x)) })} />
            : <Input id={k} type={typeof v === "number" ? "number" : "text"} value={String(v ?? "")} onChange={(e) => set({ ...cfg, [k]: typeof v === "number" ? Number(e.target.value) : e.target.value })} />}
        </div>
      ))}
    </div>
  )
}

export function RuleEditor({ rule, onDone }: { rule: RegulatoryRule; onDone: () => void }) {
  const [cfg, setCfg] = useState<Cfg>(structuredClone(rule.config))
  const [active, setActive] = useState(rule.active)
  const [eff, setEff] = useState(format(new Date(), "yyyy-MM-dd"))
  const [reason, setReason] = useState("")
  const save = useSaveRule()
  return (
    <div className="space-y-4">
      {rule.type === "eligibility_matrix" && <Matrix cfg={cfg} set={setCfg} />}
      {rule.type === "quantity_limit" && <Limits cfg={cfg} set={setCfg} />}
      {rule.type === "required_license" && <Required cfg={cfg} set={setCfg} />}
      {(rule.type === "document_expiry" || rule.type === "suspicious_pattern") && <Numbers cfg={cfg} set={setCfg} />}
      <div className="grid grid-cols-1 gap-3 border-t pt-4 sm:grid-cols-[180px_1fr]">
        <div className="space-y-1"><Label htmlFor="ef">Effective from</Label><Input id="ef" type="date" value={eff} min={format(new Date(), "yyyy-MM-dd")} onChange={(e) => setEff(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="rr">Reason / legal basis<span className="text-destructive">*</span></Label><Textarea id="rr" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Cite the regulation, directive or internal policy" /></div>
      </div>
      <label className="flex items-center gap-2 text-sm"><Switch checked={active} onCheckedChange={setActive} /> Rule active</label>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone}>Cancel</Button>
        <Button disabled={reason.trim().length < 10 || save.isPending} onClick={() => save.mutate({ id: rule.id, config: cfg, effectiveFrom: eff, reason: reason.trim(), active }, { onSuccess: onDone })}>{save.isPending && <Loader2 className="animate-spin" />} Save as version {rule.version + 1}</Button>
      </div>
    </div>
  )
}
