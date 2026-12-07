"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Calculator, Pause, Play, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable, type Column } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { promotions } from "@/features/promotions/api"
import { CAMPAIGNS, PROMO_TYPES } from "@/features/promotions/schema"
import { describePromo } from "@/features/promotions/describe"
import { useListParams } from "@/hooks/use-list-params"
import { date, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { Promotion } from "@/types/domain"


function Promotions() {
  const { params, setParams } = useListParams({ sort: "-startsAt" })
  const list = promotions.useList(params)
  const pause = promotions.useAction("pause", { success: "Promotion paused" })
  const resume = promotions.useAction("resume", { success: "Promotion resumed" })

  const columns: Column<Promotion>[] = [
    { key: "n", header: "Promotion", sort: "name", cell: (p) => <div><Link href={`/promotions/${p.id}`} className="font-medium hover:underline">{p.name}</Link><p className="text-xs text-muted-foreground">{CAMPAIGNS.find((c) => c.value === p.campaign)?.label}{p.code ? ` · ${p.code}` : ""}</p></div> },
    { key: "offer", header: "Offer", cell: (p) => describePromo(p) },
    { key: "products", header: "Products", align: "right", hideOnMobile: true, cell: (p) => num(p.productIds.length) },
    { key: "dates", header: "Validity", sort: "startsAt", hideOnMobile: true, cell: (p) => `${date(p.startsAt)} – ${date(p.endsAt)}` },
    { key: "used", header: "Used", align: "right", hideOnMobile: true, cell: (p) => `${num(p.usedCount)}${p.usageLimit ? ` / ${num(p.usageLimit)}` : ""}` },
    { key: "s", header: "Status", cell: (p) => <StatusBadge status={p.status} /> },
    {
      key: "a", header: <span className="sr-only">Actions</span>, align: "right",
      cell: (p) => (
        <Can permission={PERMISSIONS.promotionsWrite}>
          {p.status === "active" && <Button variant="ghost" size="sm" onClick={() => pause.mutate({ id: p.id })}><Pause /> Pause</Button>}
          {p.status === "paused" && <Button variant="ghost" size="sm" onClick={() => resume.mutate({ id: p.id })}><Play /> Resume</Button>}
        </Can>
      ),
    },
  ]

  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search promotions…" filters={[
        { key: "type", label: "Type", options: [...PROMO_TYPES] },
        { key: "campaign", label: "Campaign", options: [...CAMPAIGNS] },
        { key: "status", label: "Status", options: opts(["draft", "pending_approval", "scheduled", "active", "paused", "expired", "rejected"]) },
      ]} />
      <DataTable columns={columns} query={list} params={params} setParams={setParams} rowHref={(p) => `/promotions/${p.id}`} empty={{ title: "No promotions", description: "Create discount schemes, festival offers and customer-specific deals." }} />
    </>
  )
}

export default function PromotionsPage() {
  return (
    <>
      <PageHeader
        title="Discounts & promotions"
        description="Promotional schemes are validated against regulated pricing rules before they go live."
        actions={
          <>
            <Button asChild variant="outline"><Link href="/promotions/calculator"><Calculator /> Calculator</Link></Button>
            <Can permission={PERMISSIONS.promotionsWrite}><Button asChild><Link href="/promotions/new"><Plus /> New promotion</Link></Button></Can>
          </>
        }
      />
      <Suspense><Promotions /></Suspense>
    </>
  )
}
