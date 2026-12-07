"use client"

import { useState } from "react"
import { History, Pencil } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { EmptyState, ErrorState, PageSkeleton } from "@/components/common/states"
import { RuleEditor } from "@/components/admin/rule-editor"
import { rules, useRuleVersions } from "@/features/admin/compliance"
import { dateTime, humanize } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { RegulatoryRule } from "@/types/domain"

const DESCR: Record<string, string> = {
  eligibility_matrix: "Which buyer types may purchase each prescription class.",
  quantity_limit: "Maximum units per order or per month for restricted classes.",
  required_license: "Licenses each buyer type must hold (verified) before approval.",
  document_expiry: "Warning schedule and grace period for expiring licenses and registrations.",
  suspicious_pattern: "Thresholds that raise suspicious-transaction signals.",
}

function Versions({ rule, onClose }: { rule?: RegulatoryRule; onClose: () => void }) {
  const v = useRuleVersions(rule?.id)
  return (
    <Sheet open={!!rule} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader><SheetTitle>Version history — {rule?.name}</SheetTitle></SheetHeader>
        <ol className="space-y-3 px-4 pb-6">{v.data?.map((r) => (
          <li key={r.version} className="rounded-lg border p-3 text-sm">
            <p className="font-medium">v{r.version} <StatusBadge status={r.active ? "active" : "inactive"} className="ml-1" /></p>
            <p className="text-xs text-muted-foreground">Effective {dateTime(r.effectiveFrom)} · by {r.updatedBy.name}</p>
            <pre className="mt-2 max-h-40 overflow-auto rounded bg-muted p-2 text-[11px]">{JSON.stringify(r.config, null, 2)}</pre>
          </li>
        ))}</ol>
      </SheetContent>
    </Sheet>
  )
}

export default function RulesPage() {
  const q = rules.useList({ limit: 100, sort: "type" })
  const [editing, setEditing] = useState<string | null>(null)
  const [history, setHistory] = useState<RegulatoryRule>()
  return (
    <>
      <PageHeader title="Regulatory rules" description="Configurable, versioned rules enforced by the backend on registration, listing, cart, checkout and monitoring." />
      {q.isLoading ? <PageSkeleton rows={3} /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.items.length ? <EmptyState title="No rules configured" /> : (
        <div className="space-y-4">
          {q.data.items.map((r) => (
            <Card key={r.id}>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-2 text-base">{r.name} <span className="text-xs font-normal text-muted-foreground">v{r.version}</span> <StatusBadge status={r.active ? "active" : "inactive"} /></CardTitle>
                <CardDescription>{DESCR[r.type] ?? humanize(r.type)} Last changed {dateTime(r.updatedAt)} by {r.updatedBy.name}.</CardDescription>
                <CardAction className="flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setHistory(r)}><History /> History</Button>
                  {editing !== r.id && <Can permission={PERMISSIONS.complianceRules}><Button variant="outline" size="sm" onClick={() => setEditing(r.id)}><Pencil /> Edit</Button></Can>}
                </CardAction>
              </CardHeader>
              {editing === r.id && <CardContent><RuleEditor rule={r} onDone={() => setEditing(null)} /></CardContent>}
            </Card>
          ))}
        </div>
      )}
      <Versions rule={history} onClose={() => setHistory(undefined)} />
    </>
  )
}
