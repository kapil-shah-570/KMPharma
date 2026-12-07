"use client"

import { Suspense } from "react"
import { toast } from "sonner"
import { Download } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { creditNotes } from "@/features/finance/api"
import { useListParams } from "@/hooks/use-list-params"
import { api } from "@/lib/api/client"
import { errorMessage } from "@/lib/api/errors"
import { date, money } from "@/lib/format"

function CreditNotes() {
  const { params, setParams } = useListParams({ sort: "-issuedAt" })
  const list = creditNotes.useList(params)
  return (
    <>
      <PageHeader title="Credit notes" description="Issue credit notes from the invoice list. Applied credit reduces the buyer's outstanding balance." />
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search credit note, invoice or buyer…" filters={[{ key: "status", label: "Status", options: opts(["issued", "applied", "void"]) }]} dateFilter={{ label: "Issued" }}>
        <ExportButton onExport={(f) => creditNotes.exportFile(params, f)} />
      </DataToolbar>
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        columns={[
          { key: "n", header: "Credit note", cell: (c) => <span className="font-medium">{c.number}</span> },
          { key: "i", header: "Invoice", cell: (c) => c.invoice.number },
          { key: "b", header: "Buyer", cell: (c) => c.buyer.name },
          { key: "r", header: "Reason", hideOnMobile: true, cell: (c) => <span className="line-clamp-1 max-w-64">{c.reason}</span> },
          { key: "d", header: "Issued", hideOnMobile: true, cell: (c) => date(c.issuedAt) },
          { key: "a", header: "Amount", align: "right", cell: (c) => money(c.amount) },
          { key: "s", header: "Status", cell: (c) => <StatusBadge status={c.status} /> },
          { key: "dl", header: <span className="sr-only">Download</span>, align: "right", cell: (c) => <Button variant="ghost" size="icon" aria-label={`Download ${c.number}`} onClick={() => api.download(`/company/credit-notes/${c.id}/pdf`, undefined, `${c.number}.pdf`).catch((e) => toast.error(errorMessage(e)))}><Download /></Button> },
        ]}
        empty={{ title: "No credit notes" }}
      />
    </>
  )
}

export default function CreditNotesPage() {
  return <Suspense><CreditNotes /></Suspense>
}
