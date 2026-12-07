"use client"

import { use, useState } from "react"
import Link from "next/link"
import { Ban, Check, CheckCircle2, Loader2, Lock, RotateCcw, ShieldCheck, Unlock, X, XCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { EmptyState, QueryBoundary } from "@/components/common/states"
import { Skeleton } from "@/components/ui/skeleton"
import { AuditTrail } from "@/components/admin/audit-trail"
import { Facts } from "@/components/admin/facts"
import { AsyncCombobox } from "@/components/shared/async-combobox"
import { products, useImageReview, useProductDuplicates, useProductHistory, useProductModeration, useVariantControl } from "@/features/admin/catalog"
import { date, dateTime, humanize, money } from "@/lib/format"
import { BUYER_TYPE_LABELS, PERMISSIONS } from "@/lib/permissions"
import type { AdminProduct, BuyerType, MasterItem } from "@/types/domain"
import { SmartImage } from "@/components/common/smart-image"

function RegistrationDialog({ p }: { p: AdminProduct }) {
  const [open, setOpen] = useState(false)
  const [method, setMethod] = useState("registry_lookup")
  const [reference, setReference] = useState("")
  const [exp, setExp] = useState(p.registration?.expiresAt?.slice(0, 10) ?? "")
  const m = useProductModeration()
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm"><ShieldCheck /> Verify registration</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Verify product registration {p.registrationNumber}</DialogTitle><DialogDescription>Confirm against the national drug regulator&apos;s register that the number, product name, strength, form and holder match this listing.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <Select value={method} onValueChange={setMethod}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="registry_lookup">Official register lookup</SelectItem><SelectItem value="issuer_confirmation">Regulator confirmation letter</SelectItem><SelectItem value="manual_inspection">Certificate original inspected</SelectItem></SelectContent></Select>
          <div className="space-y-1"><Label htmlFor="rr">Evidence reference<span className="text-destructive">*</span></Label><Input id="rr" value={reference} onChange={(e) => setReference(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="re">Registration valid until</Label><Input id="re" type="date" value={exp} onChange={(e) => setExp(e.target.value)} /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={reference.trim().length < 3 || m.verifyRegistration.isPending} onClick={() => m.verifyRegistration.mutate({ id: p.id, body: { method, reference: reference.trim(), expiresAt: exp || undefined } }, { onSuccess: () => setOpen(false) })}>{m.verifyRegistration.isPending && <Loader2 className="animate-spin" />} Record verification</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RestrictDialog({ p }: { p: AdminProduct }) {
  const [open, setOpen] = useState(false)
  const [types, setTypes] = useState<BuyerType[]>(p.restriction?.allowedBuyerTypes ?? ["hospital"])
  const [reason, setReason] = useState("")
  const m = useProductModeration()
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline"><Lock /> {p.restricted ? "Edit restriction" : "Restrict"}</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Restrict product</DialogTitle><DialogDescription>Only selected buyer types with matching verified licenses can see prices and purchase. This applies on top of prescription-class rules.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{(Object.keys(BUYER_TYPE_LABELS) as BuyerType[]).map((t) => <label key={t} className="flex items-center gap-2 text-sm"><Checkbox checked={types.includes(t)} onCheckedChange={(c) => setTypes((x) => (c ? [...x, t] : x.filter((y) => y !== t)))} /> {BUYER_TYPE_LABELS[t]}</label>)}</div>
        <Label htmlFor="rs">Regulatory reason</Label><Textarea id="rs" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={reason.trim().length < 5 || m.restrict.isPending} onClick={() => m.restrict.mutate({ id: p.id, body: { reason: reason.trim(), allowedBuyerTypes: types } }, { onSuccess: () => setOpen(false) })}>Apply restriction</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Duplicates({ id }: { id: string }) {
  const q = useProductDuplicates(id)
  if (q.isPending) return <Skeleton className="h-32" />
  if (!q.data?.length) return <EmptyState title="No likely duplicates" description="No other listing matches on generic, strength, form, pack, GTIN or registration." />
  return (
    <Table>
      <TableHeader><TableRow><TableHead>Listing</TableHead><TableHead>Company</TableHead><TableHead>Matched on</TableHead><TableHead className="text-right">Score</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
      <TableBody>{q.data.map((d) => <TableRow key={d.product.id}><TableCell><Link href={`/products/${d.product.id}`} className="font-medium hover:underline">{d.product.name}</Link><p className="text-xs text-muted-foreground">{d.product.genericName} · {d.product.strength} · {d.product.packageSize}</p></TableCell><TableCell>{d.product.company.name}</TableCell><TableCell className="text-xs">{d.matchedOn.map(humanize).join(", ")}</TableCell><TableCell className="text-right tabular-nums">{Math.round(d.score * 100)}%</TableCell><TableCell><StatusBadge status={d.product.status} /></TableCell></TableRow>)}</TableBody>
    </Table>
  )
}

function History({ id }: { id: string }) {
  const q = useProductHistory(id)
  if (q.isPending) return <Skeleton className="h-32" />
  if (!q.data?.length) return <EmptyState title="No changes recorded" />
  return (
    <ol className="space-y-4">
      {q.data.map((h) => (
        <li key={h.id} className="rounded-lg border p-3 text-sm">
          <p className="font-medium">v{h.version} · {h.actor.name} <span className="font-normal text-muted-foreground">({humanize(h.actor.type)}) · {dateTime(h.createdAt)}</span></p>
          {h.note && <p className="text-muted-foreground">{h.note}</p>}
          <Table className="mt-2"><TableHeader><TableRow><TableHead>Field</TableHead><TableHead>Before</TableHead><TableHead>After</TableHead></TableRow></TableHeader>
            <TableBody>{h.changes.map((c) => <TableRow key={c.field}><TableCell className="font-mono text-xs">{c.field}</TableCell><TableCell className="text-xs text-muted-foreground line-through">{String(c.from ?? "—")}</TableCell><TableCell className="text-xs font-medium">{String(c.to ?? "—")}</TableCell></TableRow>)}</TableBody></Table>
        </li>
      ))}
    </ol>
  )
}

export default function ProductDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = products.useOne(id)
  const m = useProductModeration()
  const variant = useVariantControl(id)
  const img = useImageReview(id)
  return (
    <QueryBoundary query={q}>
      {(p) => {
        const regOk = p.registration?.status === "verified"
        return (
          <>
            <PageHeader
              title={<span className="flex flex-wrap items-center gap-2">{p.name} <StatusBadge status={p.status} />{p.restricted && <StatusBadge tone="danger" label="Restricted" />}</span>}
              description={<>{p.genericName} · {p.strength} · {humanize(p.dosageForm)} · by <Link href={`/companies/${p.company.id}`} className="hover:underline">{p.company.name}</Link></>}
              actions={
                <Can permission={PERMISSIONS.productsModerate}>
                  {p.status === "pending_approval" && (
                    <>
                      <ConfirmDialog title="Reject product?" destructive confirmLabel="Reject" reasonLabel="Reason (shared with seller)" onConfirm={(r) => m.reject.mutateAsync({ id: p.id, body: { reason: r! } })} trigger={<Button variant="outline"><XCircle /> Reject</Button>} />
                      <ConfirmDialog title="Approve and publish?" description={regOk ? "The listing becomes visible to eligible buyers." : "Registration is not verified — approval is blocked."} confirmLabel="Approve" reasonLabel="Notes" reasonRequired={false} onConfirm={(n) => m.approve.mutateAsync({ id: p.id, body: { notes: n } })} trigger={<Button disabled={!regOk && p.prescriptionClass !== "otc"} title={!regOk ? "Verify registration first" : undefined}><CheckCircle2 /> Approve</Button>} />
                    </>
                  )}
                  {p.status === "active" && <ConfirmDialog title="Suspend product?" description="The listing is hidden immediately; open orders are flagged for review." destructive confirmLabel="Suspend" reasonLabel="Reason" onConfirm={(r) => m.suspend.mutateAsync({ id: p.id, body: { reason: r! } })} trigger={<Button variant="destructive"><Ban /> Suspend</Button>} />}
                  {p.status === "suspended" && <ConfirmDialog title="Reinstate product?" confirmLabel="Reinstate" reasonLabel="Reason" onConfirm={(r) => m.reinstate.mutateAsync({ id: p.id, body: { reason: r! } })} trigger={<Button><RotateCcw /> Reinstate</Button>} />}
                  <RestrictDialog p={p} />
                  {p.restricted && <ConfirmDialog title="Remove restriction?" confirmLabel="Remove" reasonLabel="Reason" onConfirm={(r) => m.unrestrict.mutateAsync({ id: p.id, body: { reason: r! } })} trigger={<Button variant="ghost"><Unlock /> Unrestrict</Button>} />}
                </Can>
              }
            />
            {p.statusReason && <p className="mb-4 rounded-lg border bg-amber-50 p-3 text-sm text-amber-900">{p.statusReason}</p>}
            <Tabs defaultValue="overview">
              <TabsList className="flex-wrap">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="regulatory">Registration & restrictions</TabsTrigger>
                <TabsTrigger value="variants">Variants ({p.variants.length})</TabsTrigger>
                <TabsTrigger value="images">Images ({p.images.length})</TabsTrigger>
                <TabsTrigger value="duplicates">Duplicates</TabsTrigger>
                <TabsTrigger value="history">Change history</TabsTrigger>
                <TabsTrigger value="audit">Moderation log</TabsTrigger>
              </TabsList>
              <TabsContent value="overview" className="mt-4 space-y-4">
                <Card><CardContent><Facts cols={4} items={[["Brand", p.brandName], ["Generic", p.genericName], ["Manufacturer", p.manufacturer], ["Category", p.category.name], ["Strength", p.strength], ["Dosage form", humanize(p.dosageForm)], ["Package", p.packageSize], ["SKU", p.sku], ["GTIN", p.gtin], ["MRP", money(p.mrp)], ["Wholesale", money(p.wholesalePrice)], ["Prescription class", humanize(p.prescriptionClass)]]} /></CardContent></Card>
                <Can permission={PERMISSIONS.catalogManage}>
                  <Card><CardHeader><CardTitle className="text-base">Catalogue links</CardTitle><CardDescription>Link to master generic and brand records to power search, equivalence and duplicate detection.</CardDescription></CardHeader>
                    <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1"><Label>Generic</Label><AsyncCombobox<MasterItem> endpoint="/admin/catalog/generics" value={p.genericId} valueLabel={p.genericName} placeholder="Link generic…" toOption={(g) => ({ value: g.id, label: g.name })} onChange={(gid) => m.linkMaster.mutate({ id: p.id, body: { genericId: gid } })} /></div>
                      <div className="space-y-1"><Label>Brand</Label><AsyncCombobox<MasterItem> endpoint="/admin/catalog/brands" value={p.brandId} valueLabel={p.brandName} placeholder="Link brand…" toOption={(g) => ({ value: g.id, label: g.name })} onChange={(bid) => m.linkMaster.mutate({ id: p.id, body: { brandId: bid } })} /></div>
                    </CardContent>
                  </Card>
                </Can>
              </TabsContent>
              <TabsContent value="regulatory" className="mt-4 space-y-4">
                <Card><CardHeader><CardTitle className="text-base">Product registration</CardTitle></CardHeader><CardContent className="space-y-3">
                  <Facts items={[["Registration no.", <span key="r" className="font-mono">{p.registrationNumber ?? "Not provided"}</span>], ["Status", <StatusBadge key="s" status={regOk ? "verified" : p.registration?.status === "invalid" ? "rejected" : "pending"} label={humanize(p.registration?.status ?? "unverified")} />], ["Valid until", date(p.registration?.expiresAt)], ["Verified by", p.registration?.verifiedBy ? `${p.registration.verifiedBy.name} · ${date(p.registration.verifiedAt)} · ${humanize(p.registration.method)}` : "—"]]} />
                  <Can permission={PERMISSIONS.complianceManage}><div className="flex gap-2">{p.registrationNumber && !regOk && <RegistrationDialog p={p} />}{p.registrationNumber && <ConfirmDialog title="Mark registration invalid?" description="The product will be suspended and the seller notified." destructive confirmLabel="Mark invalid" reasonLabel="Finding" onConfirm={(r) => m.invalidateRegistration.mutateAsync({ id: p.id, body: { reason: r! } })} trigger={<Button size="sm" variant="outline">Mark invalid</Button>} />}</div></Can>
                </CardContent></Card>
                <Card><CardHeader><CardTitle className="text-base">Restrictions</CardTitle></CardHeader><CardContent className="text-sm">
                  {p.restricted ? <><p><b>Reason:</b> {p.restriction?.reason}</p><p className="mt-1"><b>Allowed buyer types:</b> {(p.restriction?.allowedBuyerTypes ?? []).map((t) => BUYER_TYPE_LABELS[t]).join(", ") || "None"}</p></> : <p className="text-muted-foreground">No product-specific restriction. Prescription-class eligibility rules still apply.</p>}
                </CardContent></Card>
              </TabsContent>
              <TabsContent value="variants" className="mt-4">
                {p.variants.length === 0 ? <EmptyState title="Single-SKU product" /> : (
                  <Table>
                    <TableHeader><TableRow><TableHead>Variant</TableHead><TableHead>SKU</TableHead><TableHead>Pack</TableHead><TableHead className="text-right">Wholesale</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
                    <TableBody>{p.variants.map((v) => (
                      <TableRow key={v.id}><TableCell className="font-medium">{v.name}</TableCell><TableCell className="font-mono text-xs">{v.sku}</TableCell><TableCell>{v.packageSize}</TableCell><TableCell className="text-right">{money(v.wholesalePrice)}</TableCell><TableCell><StatusBadge status={v.status} /></TableCell>
                        <TableCell className="text-right"><Can permission={PERMISSIONS.productsModerate}>{v.status !== "suspended" ? <ConfirmDialog title={`Suspend variant ${v.name}?`} destructive confirmLabel="Suspend" reasonLabel="Reason" onConfirm={(r) => variant.mutateAsync({ variantId: v.id, action: "suspend", reason: r! })} trigger={<Button size="sm" variant="ghost">Suspend</Button>} /> : <ConfirmDialog title="Reinstate variant?" confirmLabel="Reinstate" reasonLabel="Reason" onConfirm={(r) => variant.mutateAsync({ variantId: v.id, action: "reinstate", reason: r! })} trigger={<Button size="sm" variant="ghost">Reinstate</Button>} />}</Can></TableCell>
                      </TableRow>
                    ))}</TableBody>
                  </Table>
                )}
              </TabsContent>
              <TabsContent value="images" className="mt-4">
                {p.images.length === 0 ? <EmptyState title="No images" /> : (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                    {p.images.map((im) => (
                      <Card key={im.id} className="gap-2 p-2">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <SmartImage src={im.url} alt="" width={240} height={240} sizes="240px" className="aspect-square w-full rounded object-contain" />
                        <div className="flex items-center justify-between"><StatusBadge status={im.reviewStatus === "approved" ? "approved" : im.reviewStatus === "rejected" ? "rejected" : "pending"} />
                          <Can permission={PERMISSIONS.productsModerate}><div className="flex"><Button size="icon" variant="ghost" className="size-7" aria-label="Approve image" onClick={() => img.mutate({ imageId: im.id, decision: "approved" })}><Check className="size-3.5" /></Button><ConfirmDialog title="Reject image?" description="E.g. misleading claims, wrong product, patient data visible." destructive confirmLabel="Reject" reasonLabel="Reason" onConfirm={(r) => img.mutateAsync({ imageId: im.id, decision: "rejected", reason: r })} trigger={<Button size="icon" variant="ghost" className="size-7" aria-label="Reject image"><X className="size-3.5" /></Button>} /></div></Can>
                        </div>
                      </Card>
                    ))}
                  </div>
                )}
              </TabsContent>
              <TabsContent value="duplicates" className="mt-4"><Duplicates id={p.id} /></TabsContent>
              <TabsContent value="history" className="mt-4"><History id={p.id} /></TabsContent>
              <TabsContent value="audit" className="mt-4"><Card><CardContent><AuditTrail type="product" id={p.id} /></CardContent></Card></TabsContent>
            </Tabs>
          </>
        )
      }}
    </QueryBoundary>
  )
}
