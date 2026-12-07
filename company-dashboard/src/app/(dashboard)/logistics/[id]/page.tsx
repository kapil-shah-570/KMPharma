"use client"

import { safeHref } from "@/lib/safe-url"
import { use, useState } from "react"
import Link from "next/link"
import { CartesianGrid, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Loader2, Paperclip, Snowflake, Thermometer } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardAction } from "@/components/ui/card"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary } from "@/components/common/states"
import { Can } from "@/components/common/can"
import { FileUpload } from "@/components/common/file-upload"
import { ChartCard, tooltipStyle } from "@/components/charts/chart-card"
import { Timeline } from "@/components/shared/timeline"
import { shipments } from "@/features/logistics/api"
import { LiveLocation } from "@/features/logistics/live-location"
import { date, dateTime, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { FileRef, Shipment } from "@/types/domain"

const NEXT: Record<string, string[]> = {
  created: ["picked"],
  picked: ["in_transit"],
  in_transit: ["out_for_delivery", "failed"],
  out_for_delivery: ["delivered", "failed"],
  failed: ["in_transit", "returned"],
}

function StatusDialog({ s }: { s: Shipment }) {
  const [open, setOpen] = useState(false)
  const options = NEXT[s.status] ?? []
  const [status, setStatus] = useState(options[0] ?? "")
  const [location, setLocation] = useState("")
  const [note, setNote] = useState("")
  const [receivedBy, setReceivedBy] = useState("")
  const [pod, setPod] = useState<FileRef[]>([])
  const update = shipments.useAction<{ status: string; location?: string; note?: string; proofOfDelivery?: { receivedBy: string; fileIds: string[] } }>("status", { success: "Shipment updated", invalidate: ["orders"], onSuccess: () => setOpen(false) })
  if (!options.length) return null
  const needsPod = status === "delivered"
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button>Update status</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Update {s.number}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>New status</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{options.map((o) => <SelectItem key={o} value={o}>{o.replace(/_/g, " ")}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2"><Label htmlFor="loc">Location</Label><Input id="loc" value={location} onChange={(e) => setLocation(e.target.value)} /></div>
          {needsPod && (
            <>
              <div className="space-y-2"><Label htmlFor="rb">Received by<span className="text-destructive">*</span></Label><Input id="rb" value={receivedBy} onChange={(e) => setReceivedBy(e.target.value)} /></div>
              <div className="space-y-2"><Label>Proof of delivery (signature / photo)</Label><FileUpload purpose="pod" accept="image/*,.pdf" value={pod} onChange={setPod} /></div>
            </>
          )}
          <div className="space-y-2"><Label htmlFor="note">Note</Label><Textarea id="note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            disabled={update.isPending || !status || (needsPod && (!receivedBy.trim() || !pod.length))}
            onClick={() => update.mutate({ id: s.id, body: { status, location: location || undefined, note: note || undefined, proofOfDelivery: needsPod ? { receivedBy: receivedBy.trim(), fileIds: pod.map((p) => p.id) } : undefined } })}
          >
            {update.isPending && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function TempLogDialog({ s }: { s: Shipment }) {
  const [open, setOpen] = useState(false)
  const [temp, setTemp] = useState("")
  const [at, setAt] = useState(() => new Date().toISOString().slice(0, 16))
  const log = shipments.useAction<{ tempC: number; recordedAt: string }>("temperature-logs", { success: "Temperature recorded", onSuccess: () => { setOpen(false); setTemp("") } })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline"><Thermometer /> Add reading</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Record temperature</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2"><Label htmlFor="t">Temperature (°C)</Label><Input id="t" type="number" step="0.1" value={temp} onChange={(e) => setTemp(e.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="at">Recorded at</Label><Input id="at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={temp === "" || log.isPending} onClick={() => log.mutate({ id: s.id, body: { tempC: Number(temp), recordedAt: new Date(at).toISOString() } })}>{log.isPending && <Loader2 className="animate-spin" />} Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function ShipmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = shipments.useOne(id)
  return (
    <QueryBoundary query={q}>
      {(s) => {
        const excursions = s.temperatureLogs.filter((t) => !t.withinRange).length
        return (
          <>
            <PageHeader
              title={<span className="flex flex-wrap items-center gap-2">Shipment {s.number} <StatusBadge status={s.status} /> {s.coldChain && <StatusBadge tone="info" label="Cold chain" />}</span>}
              description={<>Order <Link href={`/orders/${s.order.id}`} className="hover:underline">{s.order.number}</Link> · {s.buyer.name} · from {s.warehouse.name}</>}
              actions={<Can permission={PERMISSIONS.logisticsWrite}><StatusDialog s={s} /></Can>}
            />
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
              <div className="space-y-6 xl:col-span-2">
                <Card>
                  <CardHeader><CardTitle className="text-base">Contents</CardTitle></CardHeader>
                  <CardContent className="overflow-x-auto">
                    <Table>
                      <TableHeader><TableRow><TableHead>Product</TableHead><TableHead>Batch</TableHead><TableHead className="text-right">Qty</TableHead></TableRow></TableHeader>
                      <TableBody>{s.items.map((i) => <TableRow key={`${i.orderItemId}-${i.batchNumber}`}><TableCell>{i.productName}</TableCell><TableCell className="font-mono">{i.batchNumber}</TableCell><TableCell className="text-right tabular-nums">{num(i.quantity)}</TableCell></TableRow>)}</TableBody>
                    </Table>
                  </CardContent>
                </Card>
                {s.coldChain && (
                  <ChartCard
                    title="Cold-chain temperature log"
                    description={excursions ? `${excursions} reading(s) outside 2–8°C` : "All readings within 2–8°C"}
                    action={<Can permission={PERMISSIONS.logisticsWrite}><TempLogDialog s={s} /></Can>}
                    empty={!s.temperatureLogs.length}
                    height={240}
                  >
                    <ResponsiveContainer>
                      <LineChart data={s.temperatureLogs}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <ReferenceArea y1={2} y2={8} fill="var(--chart-3)" fillOpacity={0.08} />
                        <XAxis dataKey="recordedAt" tickFormatter={(v) => date(v, "dd MMM HH:mm")} fontSize={11} minTickGap={30} />
                        <YAxis unit="°C" fontSize={11} width={48} domain={["dataMin - 2", "dataMax + 2"]} />
                        <Tooltip {...tooltipStyle} labelFormatter={(l) => dateTime(String(l))} formatter={(v) => `${v}°C`} />
                        <Line type="monotone" dataKey="tempC" name="Temp" stroke="var(--chart-2)" strokeWidth={2} dot={{ r: 2 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </ChartCard>
                )}
                <Can permission={PERMISSIONS.logisticsWrite}><LiveLocation s={s} /></Can>
                <Card>
                  <CardHeader><CardTitle className="text-base">Tracking</CardTitle></CardHeader>
                  <CardContent>
                    <Timeline entries={[...s.events].reverse().map((e, i) => ({ id: String(i), title: e.status, note: e.note, meta: e.location, createdAt: e.createdAt, tone: e.status === "delivered" ? "success" : e.status === "failed" ? "danger" : "default" }))} />
                  </CardContent>
                </Card>
              </div>
              <div className="space-y-6">
                <Card>
                  <CardHeader><CardTitle className="text-base">Carrier</CardTitle></CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <p><span className="text-muted-foreground">Partner:</span> {s.deliveryPartner?.name ?? "Own fleet"}</p>
                    <p><span className="text-muted-foreground">Tracking:</span> <span className="font-mono">{s.trackingNumber ?? "—"}</span></p>
                    {s.coldChain && <p className="flex items-center gap-1 text-brand-600"><Snowflake className="size-4" /> Requires 2–8°C</p>}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle className="text-base">Proof of delivery</CardTitle></CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    {s.proofOfDelivery ? (
                      <>
                        <p>Received by <b>{s.proofOfDelivery.receivedBy}</b></p>
                        <p className="text-muted-foreground">{dateTime(s.proofOfDelivery.deliveredAt)}</p>
                        {[s.proofOfDelivery.signature, s.proofOfDelivery.photo].filter(Boolean).map((f) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <a key={f!.id} href={f!.url} target="_blank" rel="noreferrer"><img loading="lazy" decoding="async" src={f!.url} alt="Proof of delivery" className="mt-2 max-h-40 rounded border" /></a>
                        ))}
                      </>
                    ) : <p className="text-muted-foreground">Not delivered yet.</p>}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle className="text-base">Documents</CardTitle><CardAction /></CardHeader>
                  <CardContent>
                    {s.documents.length === 0 ? <p className="text-sm text-muted-foreground">No documents.</p> : (
                      <ul className="space-y-1.5">{s.documents.map((d) => <li key={d.id}><a href={safeHref(d.url) ?? "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"><Paperclip className="size-3.5" /> {d.name}</a></li>)}</ul>
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          </>
        )
      }}
    </QueryBoundary>
  )
}
