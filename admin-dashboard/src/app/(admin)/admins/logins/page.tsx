"use client"

import { Suspense } from "react"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { loginEvents } from "@/features/admin/admins"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime } from "@/lib/format"

function Logins() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = loginEvents.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Email or IP…" filters={[{ key: "success", label: "Result", options: [{ value: "true", label: "Successful" }, { value: "false", label: "Failed" }] }]} dateFilter={{}}>
        <ExportButton onExport={(f) => loginEvents.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "d", header: "When", cell: (l) => dateTime(l.createdAt) },
        { key: "u", header: "Account", cell: (l) => l.user?.name ?? l.email },
        { key: "r", header: "Result", cell: (l) => (l.success ? <StatusBadge tone="success" label="Success" /> : <StatusBadge tone="danger" label={l.reason ?? "Failed"} />) },
        { key: "m", header: "MFA", cell: (l) => (l.mfa ? "Yes" : "No") },
        { key: "ip", header: "IP / location", cell: (l) => `${l.ip}${l.location ? ` · ${l.location}` : ""}` },
        { key: "ua", header: "Device", hideOnMobile: true, cell: (l) => <span className="line-clamp-1 max-w-80 text-xs">{l.userAgent}</span> },
      ]} empty={{ title: "No login events" }} />
    </>
  )
}

export default function LoginsPage() { return <><PageHeader title="Admin login history" description="Successful and failed sign-in attempts to the admin console." /><Suspense><Logins /></Suspense></> }
