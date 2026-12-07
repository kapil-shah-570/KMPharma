"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { purchaseOrders } from "@/features/purchase-orders/api"
import { branches } from "@/features/organization/api"
import { useListParams } from "@/hooks/use-list-params"
import { date, humanize, money } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function POs() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = purchaseOrders.useList(params)
  const br = branches.useList({ limit: 100 })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="PO number, supplier or product…" filters={[
        { key: "status", label: "Status", options: opts(["draft", "pending_approval", "approved", "rejected", "sent", "accepted", "partially_received", "received", "closed", "cancelled"]) },
        { key: "branchId", label: "Branch", options: (br.data?.items ?? []).map((b) => ({ value: b.id, label: b.name })) },
        { key: "source", label: "Source", options: opts(["manual", "checkout", "rfq", "reorder"]) },
      ]} dateFilter={{}}>
        <ExportButton onExport={(f) => purchaseOrders.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} rowHref={(p) => `/account/purchase-orders/${p.id}`} columns={[
        { key: "n", header: "PO", sort: "number", cell: (p) => <div><Link href={`/account/purchase-orders/${p.id}`} className="font-medium hover:underline">{p.number}</Link><p className="text-xs text-muted-foreground">v{p.version} · {date(p.createdAt)} · {humanize(p.source)}</p></div> },
        { key: "s", header: "Suppliers", cell: (p) => <span className="line-clamp-1 max-w-56">{p.suppliers.map((s) => s.name).join(", ") || "—"}</span> },
        { key: "b", header: "Branch", hideOnMobile: true, cell: (p) => p.branch.name },
        { key: "r", header: "Requested by", hideOnMobile: true, cell: (p) => p.requestedBy.name },
        { key: "m", header: "Invoice match", hideOnMobile: true, cell: (p) => p.invoiceMatch ? <StatusBadge status={p.invoiceMatch.status === "mismatch" ? "disputed" : p.invoiceMatch.status === "matched" ? "completed" : "pending"} label={humanize(p.invoiceMatch.status)} /> : "—" },
        { key: "t", header: "Total", sort: "total", align: "right", cell: (p) => <span className="font-medium tabular-nums">{money(p.total, p.currency)}</span> },
        { key: "st", header: "Status", cell: (p) => <div className="flex items-center gap-1"><StatusBadge status={p.status} />{p.pendingWithMe && <StatusBadge tone="warning" label="Your approval" />}</div> },
      ]} empty={{ title: "No purchase orders", description: "Create a PO manually, from your cart, an accepted quotation or reorder suggestions." }} />
    </>
  )
}

export default function PurchaseOrdersPage() {
  return (
    <>
      <PageHeader title="Purchase orders" description="Internal POs with approvals, amendments, goods receipts and invoice matching." actions={<Can permission={PERMISSIONS.poCreate}><Button asChild><Link href="/account/purchase-orders/new"><Plus /> New PO</Link></Button></Can>} />
      <Suspense><POs /></Suspense>
    </>
  )
}
