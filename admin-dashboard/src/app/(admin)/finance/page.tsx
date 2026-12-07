"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { transactions } from "@/features/admin/finance"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, humanize, money } from "@/lib/format"

function Txns() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = transactions.useList(params)
  return (
    <>
      <Tabs value={(params.status as string) ?? "all"} onValueChange={(v) => setParams({ status: v })} className="mb-3">
        <TabsList><TabsTrigger value="all">All</TabsTrigger><TabsTrigger value="success">Successful</TabsTrigger><TabsTrigger value="pending">Pending</TabsTrigger><TabsTrigger value="failed">Failed</TabsTrigger><TabsTrigger value="refunded">Refunded</TabsTrigger></TabsList>
      </Tabs>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Reference, gateway ref, order, buyer…" filters={[
        { key: "gateway", label: "Gateway", options: [{ value: "esewa", label: "eSewa" }, { value: "khalti", label: "Khalti" }, { value: "connectips", label: "connectIPS" }, { value: "bank", label: "Bank transfer" }] },
        { key: "type", label: "Type", options: opts(["order_payment", "subscription", "refund", "payout"]) },
        { key: "reconciled", label: "Reconciled", options: [{ value: "false", label: "Unreconciled" }, { value: "true", label: "Reconciled" }] },
      ]} dateFilter={{}}>
        <ExportButton onExport={(f) => transactions.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "r", header: "Reference", cell: (t) => <div><p className="font-mono text-sm">{t.reference}</p><p className="text-xs text-muted-foreground">{t.gateway}{t.gatewayRef ? ` · ${t.gatewayRef}` : ""}</p></div> },
        { key: "t", header: "Type", cell: (t) => humanize(t.type) },
        { key: "o", header: "Order / buyer", hideOnMobile: true, cell: (t) => <div className="text-xs">{t.order ? <Link href={`/orders/${t.order.id}`} className="hover:underline">{t.order.number}</Link> : "—"}<p className="text-muted-foreground">{t.buyer?.name}</p></div> },
        { key: "a", header: "Amount", align: "right", sort: "amount", cell: (t) => <b className="tabular-nums">{money(t.amount)}</b> },
        { key: "f", header: "Gateway fee", align: "right", hideOnMobile: true, cell: (t) => money(t.fee) },
        { key: "d", header: "Date", sort: "createdAt", hideOnMobile: true, cell: (t) => dateTime(t.createdAt) },
        { key: "rc", header: "Recon", hideOnMobile: true, cell: (t) => (t.reconciled ? <StatusBadge tone="success" label="Matched" /> : <StatusBadge tone="warning" label="Open" />) },
        { key: "s", header: "Status", cell: (t) => <div><StatusBadge status={t.status === "success" ? "completed" : t.status} label={humanize(t.status)} />{t.failureReason && <p className="mt-0.5 max-w-48 truncate text-xs text-destructive" title={t.failureReason}>{t.failureReason}</p>}</div> },
      ]} empty={{ title: "No transactions" }} />
      <p className="mt-3 text-xs text-muted-foreground">Completed financial records are immutable. Corrections are made through <Link href="/finance/adjustments" className="text-primary hover:underline">adjustments</Link>.</p>
    </>
  )
}

export default function TransactionsPage() { return <><PageHeader title="Payment transactions" /><Suspense><Txns /></Suspense></> }
