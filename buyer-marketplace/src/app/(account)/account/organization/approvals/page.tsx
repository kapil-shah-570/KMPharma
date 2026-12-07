"use client"

import { useState } from "react"
import { Loader2, Pencil, Plus, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { DataTable } from "@/components/data-table/data-table"
import { AsyncCombobox } from "@/components/shared/async-combobox"
import { approvalRules, branches } from "@/features/organization/api"
import { money } from "@/lib/format"
import type { ApprovalRule, Employee } from "@/types/domain"

const APPLIES = [
  { value: "all", label: "All purchases in range" },
  { value: "controlled", label: "Any controlled substance" },
  { value: "narcotic", label: "Any narcotic / psychotropic" },
  { value: "new_supplier", label: "First order with a new supplier" },
] as const

function RuleDialog({ rule }: { rule?: ApprovalRule }) {
  const [open, setOpen] = useState(false)
  const br = branches.useList({ limit: 100 }, { enabled: open })
  const [name, setName] = useState(rule?.name ?? "")
  const [min, setMin] = useState(rule?.minAmount ?? 0)
  const [max, setMax] = useState<number | "">(rule?.maxAmount ?? "")
  const [branchIds, setBranchIds] = useState<string[]>(rule?.branchIds ?? [])
  const [appliesTo, setAppliesTo] = useState<ApprovalRule["appliesTo"]>(rule?.appliesTo ?? ["all"])
  const [levels, setLevels] = useState<{ approverIds: string[]; names: Record<string, string> }[]>(
    rule?.levels.map((l) => ({ approverIds: l.approverIds, names: Object.fromEntries((l.approvers ?? []).map((a) => [a.id, a.name])) })) ?? [{ approverIds: [], names: {} }],
  )
  const create = approvalRules.useCreate({ success: "Approval rule created", onSuccess: () => setOpen(false) })
  const update = approvalRules.useUpdate({ success: "Approval rule updated", onSuccess: () => setOpen(false) })
  const valid = name.trim().length >= 2 && min >= 0 && (max === "" || max > min) && appliesTo.length > 0 && levels.length > 0 && levels.every((l) => l.approverIds.length > 0)
  const body = { name: name.trim(), minAmount: min, maxAmount: max === "" ? undefined : max, branchIds, appliesTo, levels: levels.map((l, i) => ({ level: i + 1, approverIds: l.approverIds })), active: rule?.active ?? true }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{rule ? <Button variant="ghost" size="icon" aria-label={`Edit ${rule.name}`}><Pencil /></Button> : <Button><Plus /> New rule</Button>}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{rule ? "Edit approval rule" : "New approval rule"}</DialogTitle><DialogDescription>Purchases matching this rule need sign-off at every level, in order, before suppliers receive them.</DialogDescription></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1"><Label htmlFor="rn">Rule name</Label><Input id="rn" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Purchases over NPR 1 lakh" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label htmlFor="mn">From amount</Label><Input id="mn" type="number" min={0} value={min} onChange={(e) => setMin(Number(e.target.value))} /></div>
            <div className="space-y-1"><Label htmlFor="mx">Up to (blank = no limit)</Label><Input id="mx" type="number" min={0} value={max} onChange={(e) => setMax(e.target.value === "" ? "" : Number(e.target.value))} /></div>
          </div>
          <fieldset className="space-y-2"><legend className="text-sm font-medium">Applies to</legend>
            {APPLIES.map((a) => <label key={a.value} className="flex items-center gap-2 text-sm"><Checkbox checked={appliesTo.includes(a.value)} onCheckedChange={(c) => setAppliesTo((x) => (c ? [...x, a.value] : x.filter((y) => y !== a.value)))} /> {a.label}</label>)}
          </fieldset>
          <fieldset className="space-y-2"><legend className="text-sm font-medium">Branches <span className="font-normal text-muted-foreground">(none = all)</span></legend>
            <div className="grid grid-cols-2 gap-2">{br.data?.items.map((b) => <label key={b.id} className="flex items-center gap-2 text-sm"><Checkbox checked={branchIds.includes(b.id)} onCheckedChange={(c) => setBranchIds((x) => (c ? [...x, b.id] : x.filter((y) => y !== b.id)))} /> {b.name}</label>)}</div>
          </fieldset>
          <div className="space-y-2">
            <p className="text-sm font-medium">Approval levels</p>
            {levels.map((l, i) => (
              <div key={i} className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center justify-between"><p className="text-sm">Level {i + 1} <span className="text-xs text-muted-foreground">(any one approver)</span></p>{levels.length > 1 && <Button variant="ghost" size="icon" className="size-7" aria-label="Remove level" onClick={() => setLevels((x) => x.filter((_, j) => j !== i))}><Trash2 className="size-3.5" /></Button>}</div>
                <AsyncCombobox<Employee> endpoint="/buyer/employees" extraParams={{ permission: "po:approve", status: "active" }} placeholder="Add approver…" aria-label={`Add approver level ${i + 1}`} value={undefined} toOption={(e) => ({ value: e.id, label: e.name, hint: e.email })}
                  onChange={(id, o) => setLevels((x) => x.map((y, j) => (j === i && !y.approverIds.includes(id) ? { approverIds: [...y.approverIds, id], names: { ...y.names, [id]: o?.label ?? id } } : y)))} />
                <div className="flex flex-wrap gap-1.5">{l.approverIds.map((id) => <span key={id} className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-xs">{l.names[id] ?? id}<button type="button" aria-label="Remove" onClick={() => setLevels((x) => x.map((y, j) => (j === i ? { ...y, approverIds: y.approverIds.filter((z) => z !== id) } : y)))}><X className="size-3" /></button></span>)}</div>
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={() => setLevels((x) => [...x, { approverIds: [], names: {} }])}><Plus /> Add level</Button>
          </div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!valid || create.isPending || update.isPending} onClick={() => (rule ? update.mutate({ id: rule.id, body }) : create.mutate(body))}>{(create.isPending || update.isPending) && <Loader2 className="animate-spin" />} Save rule</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function ApprovalWorkflowsPage() {
  const list = approvalRules.useList({ limit: 100, sort: "minAmount" })
  const update = approvalRules.useUpdate({ success: "Rule updated" })
  const remove = approvalRules.useRemove({ success: "Rule deleted" })
  return (
    <>
      <PageHeader title="Purchase approval workflows" description="Route purchase orders and checkouts for internal approval by amount, branch and product class." actions={<RuleDialog />} />
      <DataTable query={list} columns={[
        { key: "n", header: "Rule", cell: (r) => <span className="font-medium">{r.name}</span> },
        { key: "a", header: "Amount", cell: (r) => `${money(r.minAmount)} – ${r.maxAmount !== undefined ? money(r.maxAmount) : "no limit"}` },
        { key: "t", header: "Applies to", hideOnMobile: true, cell: (r) => <span className="text-xs">{r.appliesTo.map((x) => APPLIES.find((a) => a.value === x)?.label).join(", ")}</span> },
        { key: "l", header: "Levels", cell: (r) => <span className="text-xs">{r.levels.map((l) => `L${l.level}: ${(l.approvers ?? []).map((a) => a.name).join(" / ")}`).join(" → ")}</span> },
        { key: "s", header: "Active", cell: (r) => <div className="flex items-center gap-2"><Switch aria-label={`Active: ${r.name}`} checked={r.active} onCheckedChange={(v) => update.mutate({ id: r.id, body: { active: v } })} /><StatusBadge status={r.active ? "active" : "inactive"} /></div> },
        { key: "x", header: <span className="sr-only">Actions</span>, align: "right", cell: (r) => <div className="flex justify-end"><RuleDialog rule={r} /><ConfirmDialog title={`Delete ${r.name}?`} description="POs already in approval keep their current chain." destructive confirmLabel="Delete" onConfirm={() => remove.mutateAsync(r.id)} trigger={<Button variant="ghost" size="icon" aria-label="Delete rule"><Trash2 /></Button>} /></div> },
      ]} empty={{ title: "No approval rules", description: "Without rules, purchases go straight to suppliers." }} />
    </>
  )
}
