"use client"

import { Suspense } from "react"
import Link from "next/link"
import { PageHeader } from "@/components/common/page-header"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { commissionLedger } from "@/features/admin/finance"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, money } from "@/lib/format"

function Ledger() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = commissionLedger.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Sub-order, seller or rule…" dateFilter={{}}>
        <ExportButton onExport={(f) => commissionLedger.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "d", header: "Date", cell: (e) => dateTime(e.createdAt) },
        { key: "o", header: "Sub-order", cell: (e) => <Link href={`/orders?search=${e.subOrder.number}`} className="hover:underline">{e.subOrder.number}</Link> },
        { key: "s", header: "Seller", cell: (e) => e.seller.name },
        { key: "c", header: "Category", hideOnMobile: true, cell: (e) => e.category ?? "—" },
        { key: "b", header: "Base", align: "right", cell: (e) => money(e.base) },
        { key: "r", header: "Rule applied", hideOnMobile: true, cell: (e) => <span className="text-xs">{e.rule.name} v{e.rule.version} · {e.rate}</span> },
        { key: "cm", header: "Commission", align: "right", cell: (e) => <b className="tabular-nums">{money(e.commission)}</b> },
        { key: "t", header: "Txn fee", align: "right", hideOnMobile: true, cell: (e) => money(e.transactionFee) },
      ]} empty={{ title: "No commission entries" }} />
    </>
  )
}

export default function LedgerPage() { return <><PageHeader title="Commission ledger" description="Immutable record of commission calculated on each sub-order." /><Suspense><Ledger /></Suspense></> }
