"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { AlarmClock, BellRing, Download, FileMinus, FileWarning, HandCoins, MoreHorizontal, Wallet, Percent } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { PageHeader } from "@/components/common/page-header"
import { StatCard } from "@/components/common/stat-card"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { ChartCard, tooltipStyle } from "@/components/charts/chart-card"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { invoices, useFinanceSummary, useSendReminder } from "@/features/finance/api"
import { CreditNoteDialog, RecordPaymentDialog } from "@/features/finance/dialogs"
import { downloadInvoicePdf } from "@/features/orders/api"
import { useListParams } from "@/hooks/use-list-params"
import { errorMessage } from "@/lib/api/errors"
import { compactMoney, date, money } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { cn } from "@/lib/utils"

const AGING_LABELS: Record<string, string> = { current: "Not due", "1_30": "1–30 days", "31_60": "31–60", "61_90": "61–90", "90_plus": "90+" }

function Invoices() {
  const { params, setParams } = useListParams({ sort: "-issuedAt" })
  const list = invoices.useList(params)
  const summary = useFinanceSummary()
  const remind = useSendReminder()
  const s = summary.data

  return (
    <>
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Receivables" value={money(s?.receivables)} icon={Wallet} loading={summary.isLoading} />
        <StatCard label="Overdue" value={money(s?.overdue)} icon={FileWarning} tone="danger" loading={summary.isLoading} href="/finance?status=overdue" />
        <StatCard label="Collected (30d)" value={money(s?.collectedThisPeriod)} icon={HandCoins} tone="success" loading={summary.isLoading} href="/finance/payments" />
        <StatCard label="Pending settlement" value={money(s?.pendingSettlement)} icon={AlarmClock} loading={summary.isLoading} href="/finance/settlements" />
        <StatCard label="Commission (30d)" value={money(s?.commissionThisPeriod)} icon={Percent} loading={summary.isLoading} />
      </div>
      <ChartCard title="Receivables aging" className="mb-6" height={200} loading={summary.isLoading} empty={!s?.aging.some((a) => a.amount > 0)}>
        <ResponsiveContainer>
          <BarChart data={s?.aging.map((a) => ({ ...a, label: AGING_LABELS[a.bucket] }))}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" fontSize={12} tickLine={false} axisLine={false} />
            <YAxis tickFormatter={(v) => compactMoney(v)} fontSize={12} tickLine={false} axisLine={false} width={64} />
            <Tooltip {...tooltipStyle} formatter={(v) => money(Number(v))} />
            <Bar dataKey="amount" name="Outstanding" fill="var(--chart-4)" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search invoice, order or buyer…" filters={[{ key: "status", label: "Status", options: opts(["issued", "partially_paid", "paid", "overdue", "void"]) }]} dateFilter={{ label: "Issued" }}>
        <ExportButton onExport={(f) => invoices.exportFile(params, f)} />
      </DataToolbar>
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        columns={[
          { key: "n", header: "Invoice", sort: "number", cell: (i) => <div><p className="font-medium">{i.number}</p><p className="text-xs text-muted-foreground">Issued {date(i.issuedAt)}</p></div> },
          { key: "o", header: "Order", hideOnMobile: true, cell: (i) => <Link href={`/orders/${i.order.id}`} className="hover:underline">{i.order.number}</Link> },
          { key: "b", header: "Buyer", cell: (i) => i.buyer.name },
          { key: "t", header: "Total", sort: "total", align: "right", cell: (i) => money(i.total) },
          { key: "bal", header: "Balance", sort: "balance", align: "right", cell: (i) => <span className={cn("tabular-nums", i.balance > 0 && "font-medium")}>{money(i.balance)}</span> },
          { key: "d", header: "Due", sort: "dueAt", hideOnMobile: true, cell: (i) => <span className={i.status === "overdue" ? "text-destructive" : ""}>{date(i.dueAt)}</span> },
          { key: "s", header: "Status", cell: (i) => <StatusBadge status={i.status} /> },
          {
            key: "a", header: <span className="sr-only">Actions</span>, align: "right",
            cell: (i) => (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions for ${i.number}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => downloadInvoicePdf(i.id, i.number).catch((e) => toast.error(errorMessage(e)))}><Download /> Download PDF</DropdownMenuItem>
                  {i.balance > 0 && i.status !== "void" && (
                    <Can permission={PERMISSIONS.financeWrite}>
                      <DropdownMenuItem onClick={() => remind.mutate(i.id)}><BellRing /> Send reminder</DropdownMenuItem>
                      <RecordPaymentDialog invoice={i} trigger={<DropdownMenuItem onSelect={(e) => e.preventDefault()}><HandCoins /> Record payment</DropdownMenuItem>} />
                    </Can>
                  )}
                  {i.status !== "void" && (
                    <Can permission={PERMISSIONS.financeWrite}>
                      <CreditNoteDialog invoice={i} trigger={<DropdownMenuItem onSelect={(e) => e.preventDefault()}><FileMinus /> Issue credit note</DropdownMenuItem>} />
                    </Can>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            ),
          },
        ]}
        empty={{ title: "No invoices", description: "Invoices are generated from confirmed orders." }}
      />
    </>
  )
}

export default function FinancePage() {
  return (
    <>
      <PageHeader title="Invoices" description="Sales invoices, receivables and collections." />
      <Suspense><Invoices /></Suspense>
    </>
  )
}
