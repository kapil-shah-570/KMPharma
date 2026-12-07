"use client"

import { Suspense, useState } from "react"
import { ShieldCheck, ShieldX } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { audit, useAuditChain } from "@/features/admin/shared"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, humanize } from "@/lib/format"
import type { AuditEntry } from "@/types/domain"

function Audit() {
  const { params, setParams } = useListParams({ sort: "-seq" })
  const list = audit.useList(params)
  const chain = useAuditChain()
  const [entry, setEntry] = useState<AuditEntry>()
  return (
    <>
      <Card className={`mb-4 ${chain.data && !chain.data.intact ? "border-red-300 bg-red-50" : ""}`}>
        <CardContent className="flex items-center gap-3 text-sm">
          {chain.data?.intact === false ? <ShieldX className="size-5 text-destructive" /> : <ShieldCheck className="size-5 text-emerald-600" />}
          {chain.isLoading ? "Verifying hash chain…" : chain.data?.intact ? `Tamper-evident chain verified through #${chain.data.checkedThrough}. Entries cannot be edited or deleted.` : chain.data ? `Integrity failure detected at entry #${chain.data.firstBrokenSeq}. Escalate to security immediately.` : "Integrity check unavailable"}
        </CardContent>
      </Card>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Action, actor, entity id, reason…" filters={[
        { key: "actorType", label: "Actor", options: [{ value: "admin", label: "Admins" }, { value: "seller", label: "Sellers" }, { value: "buyer", label: "Buyers" }, { value: "system", label: "System" }] },
        { key: "entityType", label: "Entity", options: ["company", "buyer", "product", "license", "order", "dispute", "settlement", "adjustment", "refund", "commission_rule", "regulatory_rule", "recall", "admin", "settings"].map((v) => ({ value: v, label: humanize(v) })) },
        { key: "stepUp", label: "MFA", options: [{ value: "true", label: "Step-up verified" }] },
      ]} dateFilter={{}}>
        <ExportButton onExport={(f) => audit.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "s", header: "#", cell: (e) => <span className="font-mono text-xs">{e.seq}</span> },
        { key: "d", header: "When", cell: (e) => dateTime(e.createdAt) },
        { key: "a", header: "Actor", cell: (e) => <div className="text-sm">{e.actor.name}<p className="text-xs text-muted-foreground">{humanize(e.actor.type)}{e.actor.role ? ` · ${humanize(e.actor.role)}` : ""}</p></div> },
        { key: "ac", header: "Action", cell: (e) => <button type="button" className="font-medium text-primary hover:underline" onClick={() => setEntry(e)}>{humanize(e.action)}</button> },
        { key: "t", header: "Entity", cell: (e) => `${humanize(e.entity.type)} · ${e.entity.label ?? e.entity.id}` },
        { key: "m", header: "MFA", hideOnMobile: true, cell: (e) => (e.stepUp ? <StatusBadge tone="success" label="Yes" /> : "—") },
        { key: "ip", header: "IP", hideOnMobile: true, cell: (e) => e.ip ?? "—" },
      ]} empty={{ title: "No audit entries" }} />
      <Sheet open={!!entry} onOpenChange={(o) => !o && setEntry(undefined)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          <SheetHeader><SheetTitle>Audit entry #{entry?.seq}</SheetTitle></SheetHeader>
          {entry && (
            <div className="space-y-3 px-4 pb-6 text-sm">
              <p><b>{humanize(entry.action)}</b> on {humanize(entry.entity.type)} {entry.entity.label ?? entry.entity.id}</p>
              <p className="text-muted-foreground">{entry.actor.name} · {dateTime(entry.createdAt)} · {entry.ip}</p>
              {entry.reason && <p className="rounded-md bg-muted p-2">“{entry.reason}”</p>}
              {entry.changes?.length ? <table className="w-full text-xs"><thead><tr><th className="text-left">Field</th><th className="text-left">Before</th><th className="text-left">After</th></tr></thead><tbody>{entry.changes.map((c) => <tr key={c.field} className="border-t"><td className="py-1 font-mono">{c.field}</td><td className="py-1 text-muted-foreground">{JSON.stringify(c.from)}</td><td className="py-1">{JSON.stringify(c.to)}</td></tr>)}</tbody></table> : null}
              <div className="rounded-md border p-2 font-mono text-[11px] break-all"><p>hash: {entry.hash}</p><p className="text-muted-foreground">prev: {entry.prevHash}</p></div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  )
}

export default function AuditPage() { return <><PageHeader title="Audit log" description="Append-only, hash-chained record of every critical action across the marketplace." /><Suspense><Audit /></Suspense></> }
