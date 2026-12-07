"use client"

import { Suspense } from "react"
import Link from "next/link"
import { CalendarClock, Plus, Power } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { DataTable, type Column } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { priceRules } from "@/features/pricing/api"
import { PriceRuleDialog } from "@/features/pricing/price-rule-dialog"
import { BUYER_CATEGORIES, RULE_TYPES } from "@/features/pricing/schema"
import { useListParams } from "@/hooks/use-list-params"
import { date, money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { PriceRule } from "@/types/domain"

function RulesTable() {
  const { params, setParams } = useListParams({ sort: "-effectiveFrom" })
  const list = priceRules.useList(params)
  const deactivate = priceRules.useAction("deactivate", { success: "Rule deactivated" })

  const columns: Column<PriceRule>[] = [
    { key: "name", header: "Rule", sort: "name", cell: (r) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-muted-foreground">{RULE_TYPES.find((t) => t.value === r.type)?.label}</p></div> },
    { key: "product", header: "Product", cell: (r) => <Link href={`/products/${r.product.id}`} className="hover:underline">{r.product.name}</Link> },
    { key: "applies", header: "Applies to", hideOnMobile: true, cell: (r) => r.customer?.name ?? (r.buyerCategory ? BUYER_CATEGORIES.find((b) => b.value === r.buyerCategory)?.label : "All buyers") },
    {
      key: "price", header: "Price", align: "right",
      cell: (r) => r.tiers.length === 1 ? <span className="tabular-nums">{money(r.tiers[0].unitPrice)}</span> : (
        <div className="space-y-0.5 text-xs tabular-nums">
          {r.tiers.map((t, i) => <p key={i}>{num(t.minQty)}{t.maxQty ? `–${num(t.maxQty)}` : "+"}: <b>{money(t.unitPrice)}</b></p>)}
        </div>
      ),
    },
    { key: "eff", header: "Effective", sort: "effectiveFrom", hideOnMobile: true, cell: (r) => `${date(r.effectiveFrom)} → ${r.effectiveTo ? date(r.effectiveTo) : "open"}` },
    { key: "prio", header: "Priority", align: "right", hideOnMobile: true, cell: (r) => r.priority },
    { key: "status", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
    {
      key: "actions", header: <span className="sr-only">Actions</span>, align: "right",
      cell: (r) => (
        <Can permission={PERMISSIONS.pricingWrite}>
          {(r.status === "active" || r.status === "scheduled") && (
            <div className="flex justify-end gap-1">
              <PriceRuleDialog rule={r} trigger={<Button variant="ghost" size="sm"><CalendarClock /> {r.status === "scheduled" ? "Edit" : "Change"}</Button>} />
              <ConfirmDialog
                title="Deactivate rule?"
                description={`${r.name} will stop applying to new orders immediately.`}
                confirmLabel="Deactivate" destructive
                onConfirm={() => deactivate.mutateAsync({ id: r.id })}
                trigger={<Button variant="ghost" size="icon" aria-label="Deactivate"><Power /></Button>}
              />
            </div>
          )}
        </Can>
      ),
    },
  ]

  return (
    <>
      <DataToolbar
        params={params}
        setParams={setParams}
        searchPlaceholder="Search rule or product…"
        filters={[
          { key: "type", label: "Type", options: [...RULE_TYPES] },
          { key: "status", label: "Status", options: opts(["scheduled", "active", "expired", "inactive"]) },
          { key: "buyerCategory", label: "Buyer category", options: BUYER_CATEGORIES },
        ]}
      >
        <ExportButton onExport={(f) => priceRules.exportFile(params, f)} />
      </DataToolbar>
      <DataTable columns={columns} query={list} params={params} setParams={setParams} empty={{ title: "No price rules", description: "Products use their base wholesale price until you add rules." }} />
    </>
  )
}

export default function PricingPage() {
  return (
    <>
      <PageHeader
        title="Wholesale pricing"
        description="Quantity tiers, buyer-category, contract and negotiated prices with effective dates. Orders always keep the price at the time they were placed."
        actions={
          <>
            <Button asChild variant="outline"><Link href="/pricing/history">Price history</Link></Button>
            <Can permission={PERMISSIONS.pricingWrite}><PriceRuleDialog trigger={<Button><Plus /> New rule</Button>} /></Can>
          </>
        }
      />
      <Suspense><RulesTable /></Suspense>
    </>
  )
}
