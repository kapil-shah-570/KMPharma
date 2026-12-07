"use client"

import { use } from "react"
import Link from "next/link"
import { Check, Clock, MapPin, Package, Radio, Snowflake, Truck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary } from "@/components/common/states"
import { Timeline } from "@/components/shared/timeline"
import { TrackingMap } from "@/components/shared/tracking-map"
import { useShipmentTracking } from "@/features/tracking/api"
import { ago, dateTime, num } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { ShipmentTracking } from "@/types/domain"

const STEPS: { key: ShipmentTracking["status"]; label: string; icon: typeof Package }[] = [
  { key: "created", label: "Packed", icon: Package },
  { key: "picked", label: "Picked up", icon: Truck },
  { key: "in_transit", label: "In transit", icon: Truck },
  { key: "out_for_delivery", label: "Out for delivery", icon: MapPin },
  { key: "delivered", label: "Delivered", icon: Check },
]

function Progress({ status }: { status: ShipmentTracking["status"] }) {
  const reached = Math.max(0, STEPS.findIndex((s) => s.key === status))
  const problem = status === "failed" || status === "returned"
  return (
    <ol className="grid grid-cols-5 gap-1" aria-label="Delivery progress">
      {STEPS.map((s, i) => {
        const done = !problem && i <= reached
        return (
          <li key={s.key} className="flex flex-col items-center gap-1.5 text-center">
            <span className={cn("flex size-9 items-center justify-center rounded-full border-2", done ? "border-primary bg-primary text-primary-foreground" : "border-muted text-muted-foreground", !problem && i === reached && status !== "delivered" && "ring-4 ring-primary/20")}>
              <s.icon className="size-4" />
            </span>
            <span className={cn("text-xs", done ? "font-medium" : "text-muted-foreground")}>{s.label}</span>
          </li>
        )
      })}
    </ol>
  )
}

export default function ShipmentTrackingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = useShipmentTracking(id)
  return (
    <QueryBoundary query={q}>
      {(t) => {
        const live = !["delivered", "returned"].includes(t.status) && !!t.currentLocation && Date.now() - +new Date(t.currentLocation.at) < 15 * 60_000
        return (
          <div className="space-y-6">
            <PageHeader
              title={`Tracking ${t.number}`}
              description={`Order ${t.order.number}${t.supplier ? ` · ${t.supplier}` : ""}${t.carrier ? ` · ${t.carrier}` : ""}${t.trackingNumber ? ` · ${t.trackingNumber}` : ""}`}
              actions={<Button asChild variant="outline"><Link href={`/account/orders/${t.order.id}`}>View order</Link></Button>}
            />

            <Card>
              <CardContent className="space-y-5 pt-6">
                <div className="flex flex-wrap items-center gap-3">
                  <StatusBadge status={t.status} />
                  {live && <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"><Radio className="size-3 animate-pulse" /> Live</span>}
                  {t.eta && t.status !== "delivered" && <span className="inline-flex items-center gap-1.5 text-sm"><Clock className="size-4 text-muted-foreground" /> Expected by <b>{dateTime(t.eta)}</b></span>}
                  {t.deliveredAt && <span className="text-sm">Delivered {dateTime(t.deliveredAt)}</span>}
                </div>
                <Progress status={t.status} />
              </CardContent>
            </Card>

            <div className="grid gap-6 lg:grid-cols-3">
              <div className="space-y-6 lg:col-span-2">
                <Card>
                  <CardHeader><CardTitle className="text-base">Where it is now</CardTitle></CardHeader>
                  <CardContent className="space-y-3">
                    <TrackingMap lat={t.currentLocation?.lat} lng={t.currentLocation?.lng} label={t.currentLocation?.label} />
                    <p className="text-sm text-muted-foreground">
                      {t.currentLocation
                        ? <>{t.currentLocation.label ? <b className="text-foreground">{t.currentLocation.label}</b> : "Position updated"} · {ago(t.currentLocation.at)}</>
                        : t.status === "created" ? "Packed at the supplier's warehouse, waiting for pickup." : "The courier hasn't shared a live position yet."}
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle className="text-base">Journey</CardTitle></CardHeader>
                  <CardContent>
                    <Timeline entries={[...t.events].reverse().map((e, i) => ({ id: String(i), title: e.status.replace(/_/g, " "), note: e.note, meta: e.location, createdAt: e.createdAt, tone: e.status === "delivered" ? "success" : e.status === "failed" ? "danger" : "default" }))} />
                  </CardContent>
                </Card>
              </div>

              <div className="space-y-6">
                <Card>
                  <CardHeader><CardTitle className="text-base">Route</CardTitle></CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <p><span className="text-muted-foreground">From</span> <b>{t.from ?? "Supplier warehouse"}</b></p>
                    <p><span className="text-muted-foreground">To</span> <b>{t.to ?? "Your branch"}</b></p>
                    {t.coldChain && (
                      <p className={cn("flex items-center gap-1.5", t.lastTemperature && !t.lastTemperature.withinRange && "text-destructive")}>
                        <Snowflake className="size-4" /> Cold chain{t.lastTemperature ? `: ${t.lastTemperature.tempC}°C ${ago(t.lastTemperature.recordedAt)}` : ""}
                      </p>
                    )}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle className="text-base">In this package</CardTitle></CardHeader>
                  <CardContent>
                    <ul className="space-y-2 text-sm">
                      {t.items.map((i, idx) => <li key={idx} className="flex justify-between gap-2"><span>{i.productName}<span className="block text-xs text-muted-foreground">batch {i.batchNumber}</span></span><b className="tabular-nums">× {num(i.quantity)}</b></li>)}
                    </ul>
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>
        )
      }}
    </QueryBoundary>
  )
}
