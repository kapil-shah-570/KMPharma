"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { CalendarClock, CreditCard, Download, FileWarning, HandCoins, Loader2, Wallet } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { PageHeader } from "@/components/common/page-header"
import { StatCard } from "@/components/common/stat-card"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/common/date-range-filter"
import { downloadFinanceReport, invoices, useFinanceSummary } from "@/features/finance/api"
import { PayDialog } from "@/features/finance/pay-dialog"
import { downloadInvoice } from "@/features/orders/api"
import { useListParams } from "@/hooks/use-list-params"
import { errorMessage } from "@/lib/api/errors"
import { date, humanize, money } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { cn } from "@/lib/utils"

function Reports() {
  const [range, setRange] = useState<RangeValue>(rangeFromPreset("90d"))
  const [busy, setBusy] = useState(false)
  async function go(kind: "statement" | "aging" | "purchases" | "tax", format: "pdf" | "xlsx") {
    setBusy(true)
    try { await downloadFinanceReport(kind, { from: range.from, to: range.to, format }) } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <DateRangeFilter value={range} onChange={setRange} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="outline" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Download />} Financial reports</Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => go("statement", "pdf")}>Account statement (PDF)</DropdownMenuItem>
          <DropdownMenuItem onClick={() => go("aging", "xlsx")}>Payables aging (Excel)</DropdownMenuItem>
          <DropdownMenuItem onClick={() => go("purchases", "xlsx")}>Purchase register (Excel)</DropdownMenuItem>
          <DropdownMenuItem onClick={() => go("tax", "xlsx")}>Input tax / VAT (Excel)</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function Invoices() {
  const { params, setParams } = useListParams({ sort: "dueAt" })
  const list = invoices.useList(params)
  const sum = useFinanceSummary()
  const s = sum.data
  return (
    <>
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Outstanding" value={money(s?.outstanding)} icon={Wallet} loading={sum.isLoading} />
        <StatCard label="Overdue" value={money(s?.overdue)} icon={FileWarning} tone="danger" loading={sum.isLoading} href="/account/finance?status=overdue" />
        <StatCard label="Due this week" value={money(s?.dueThisWeek)} icon={CalendarClock} tone="warning" loading={sum.isLoading} />
        <StatCard label="Paid this month" value={money(s?.paidThisMonth)} icon={HandCoins} tone="success" loading={sum.isLoading} href="/account/finance/payments" />
        <StatCard label="Credit available" value={money(s?.creditAvailable)} icon={CreditCard} loading={sum.isLoading} href="/account/finance/credit" hint={s ? `of ${money(s.creditLimit)}` : undefined} />
      </div>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Invoice, order or supplier…" filters={[
        { key: "status", label: "Status", options: [...opts(["issued", "partially_paid", "paid", "overdue", "void"]), { value: "outstanding", label: "Outstanding" }] },
        { key: "matchStatus", label: "PO match", options: opts(["pending", "matched", "mismatch"]) },
      ]} dateFilter={{ label: "Due", fromKey: "dueFrom", toKey: "dueTo" }}>
        <ExportButton onExport={(f) => invoices.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "Invoice", sort: "number", cell: (i) => <div><Link href={`/account/finance/invoices/${i.id}`} className="font-medium hover:underline">{i.number}</Link><p className="text-xs text-muted-foreground">Issued {date(i.issuedAt)}</p></div> },
        { key: "s", header: "Supplier", cell: (i) => i.supplier.name },
        { key: "o", header: "Order", hideOnMobile: true, cell: (i) => <Link href={`/account/orders/${i.order.id}`} className="hover:underline">{i.order.number}</Link> },
        { key: "t", header: "Total", align: "right", cell: (i) => money(i.total) },
        { key: "b", header: "Balance", sort: "balance", align: "right", cell: (i) => <b className="tabular-nums">{money(i.balance)}</b> },
        { key: "d", header: "Due", sort: "dueAt", cell: (i) => <span className={cn(i.status === "overdue" && "font-medium text-destructive")}>{date(i.dueAt)}</span> },
        { key: "m", header: "PO match", hideOnMobile: true, cell: (i) => i.matchStatus ? <StatusBadge status={i.matchStatus === "matched" ? "completed" : i.matchStatus === "mismatch" ? "disputed" : "pending"} label={humanize(i.matchStatus)} /> : "—" },
        { key: "st", header: "Status", cell: (i) => <StatusBadge status={i.status} /> },
        { key: "a", header: <span className="sr-only">Actions</span>, align: "right", cell: (i) => (
          <div className="flex justify-end gap-1">
            <Button variant="ghost" size="icon" aria-label={`Download ${i.number}`} onClick={() => downloadInvoice(i.id, i.number).catch((e) => toast.error(errorMessage(e)))}><Download /></Button>
            {i.balance > 0 && i.status !== "void" && <Can permission={PERMISSIONS.financeWrite}><PayDialog invoice={i} trigger={<Button size="sm">Pay</Button>} /></Can>}
          </div>
        ) },
      ]} empty={{ title: "No invoices", description: "Supplier invoices appear here once orders are dispatched." }} />
    </>
  )
}

export default function FinancePage() {
  return <><PageHeader title="Purchase invoices" description="Payables across all suppliers." actions={<Reports />} /><Suspense><Invoices /></Suspense></>
}
