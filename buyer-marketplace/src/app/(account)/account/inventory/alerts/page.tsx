"use client"

import { Suspense } from "react"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { inventory } from "@/features/inventory/api"
import { useListParams } from "@/hooks/use-list-params"
import { date, num } from "@/lib/format"

function Alerts() {
  const { params, setParams } = useListParams({ status: "near_expiry", sort: "expiresAt" })
  const list = inventory.useList(params)
  return (
    <>
      <PageHeader title="Inventory alerts" description="Near-expiry is flagged 90 days before expiry. Low stock uses each item's reorder level." />
      <Tabs value={String(params.status)} onValueChange={(v) => setParams({ status: v, sort: v === "low_stock" ? "quantity" : "expiresAt" })} className="mb-3">
        <TabsList><TabsTrigger value="near_expiry">Near expiry</TabsTrigger><TabsTrigger value="expired">Expired</TabsTrigger><TabsTrigger value="low_stock">Low stock</TabsTrigger><TabsTrigger value="out_of_stock">Out of stock</TabsTrigger></TabsList>
      </Tabs>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "p", header: "Product", cell: (i) => <span className="font-medium">{i.product.name}</span> },
        { key: "b", header: "Batch", cell: (i) => <span className="font-mono text-xs">{i.batchNumber}</span> },
        { key: "br", header: "Branch", cell: (i) => i.branch.name },
        { key: "e", header: "Expiry", cell: (i) => `${date(i.expiresAt)} (${i.daysToExpiry}d)` },
        { key: "q", header: "On hand", align: "right", cell: (i) => `${num(i.quantity)} / reorder ${num(i.reorderLevel)}` },
        { key: "s", header: "Status", cell: (i) => <StatusBadge status={i.status} /> },
      ]} empty={{ title: "No items in this alert" }} />
    </>
  )
}

export default function AlertsPage() { return <Suspense><Alerts /></Suspense> }
