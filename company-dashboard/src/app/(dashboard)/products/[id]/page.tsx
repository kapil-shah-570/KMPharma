"use client"

import { safeHref } from "@/lib/safe-url"
import { use } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Copy, Pencil, Send, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary } from "@/components/common/states"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { products } from "@/features/products/api"
import { batches } from "@/features/inventory/api"
import { priceHistory } from "@/features/pricing/api"
import { date, dateTime, humanize, money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { Product } from "@/types/domain"
import { SmartImage } from "@/components/common/smart-image"

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{value || "—"}</dd>
    </div>
  )
}

function Overview({ p }: { p: Product }) {
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
      <div className="space-y-6 xl:col-span-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Product details</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label="Brand" value={p.brandName} />
              <Field label="Generic name" value={p.genericName} />
              <Field label="Manufacturer" value={p.manufacturer} />
              <Field label="Category" value={p.category.name} />
              <Field label="Strength" value={p.strength} />
              <Field label="Dosage form" value={humanize(p.dosageForm)} />
              <Field label="Package size" value={p.packageSize} />
              <Field label="Unit" value={humanize(p.unit)} />
              <Field label="SKU" value={<span className="font-mono">{p.sku}</span>} />
              <Field label="GTIN" value={p.gtin} />
              <Field label="Registration no." value={p.registrationNumber} />
              <Field label="Regulatory class" value={p.regulatoryClass} />
              <Field label="Prescription class" value={humanize(p.prescriptionClass)} />
              <Field label="Storage" value={`${humanize(p.storage.condition)}${p.storage.minTempC !== undefined ? ` (${p.storage.minTempC}–${p.storage.maxTempC}°C)` : ""}`} />
              <Field label="Availability" value={humanize(p.availability)} />
            </dl>
            <div className="mt-4">
              <p className="text-xs text-muted-foreground">Active ingredients</p>
              <p className="text-sm font-medium">{p.activeIngredients.map((i) => `${i.name} ${i.strength}`).join(", ")}</p>
            </div>
            {p.description && <p className="mt-4 whitespace-pre-line text-sm text-muted-foreground">{p.description}</p>}
          </CardContent>
        </Card>
        {p.variants.length > 0 && (
          <Card>
            <CardHeader><CardTitle className="text-base">Variants</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>SKU</TableHead><TableHead>Pack</TableHead><TableHead className="text-right">MRP</TableHead><TableHead className="text-right">Wholesale</TableHead><TableHead className="text-right">MOQ</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                <TableBody>
                  {p.variants.map((v) => (
                    <TableRow key={v.id ?? v.sku}>
                      <TableCell className="font-medium">{v.name}</TableCell>
                      <TableCell className="font-mono text-xs">{v.sku}</TableCell>
                      <TableCell>{v.packageSize}</TableCell>
                      <TableCell className="text-right">{money(v.mrp)}</TableCell>
                      <TableCell className="text-right">{money(v.wholesalePrice)}</TableCell>
                      <TableCell className="text-right">{num(v.minOrderQty)}</TableCell>
                      <TableCell><StatusBadge status={v.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </div>
      <div className="space-y-6">
        {p.images.length > 0 && (
          <Card>
            <CardContent className="grid grid-cols-3 gap-2">
              {p.images.map((img) => (
                // eslint-disable-next-line @next/next/no-img-element
                <a key={img.id} href={safeHref(img.url) ?? "#"} target="_blank" rel="noreferrer"><SmartImage src={img.url} alt={p.name} width={240} height={240} sizes="240px" className="aspect-square w-full rounded-md border object-cover" /></a>
              ))}
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader><CardTitle className="text-base">Pricing</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4">
              <Field label="MRP" value={money(p.mrp)} />
              <Field label="Wholesale" value={money(p.wholesalePrice)} />
              <Field label="Tax" value={p.tax.taxable ? `${p.tax.rate}% ${p.tax.inclusive ? "(inclusive)" : ""}` : "Exempt"} />
              <Field label="HS code" value={p.tax.hsCode} />
              <Field label="Min order" value={num(p.minOrderQty)} />
              <Field label="Max order" value={num(p.maxOrderQty)} />
            </dl>
            <Button asChild variant="outline" size="sm" className="mt-4 w-full"><Link href={`/pricing?productId=${p.id}`}>Manage price rules</Link></Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Stock</CardTitle></CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold tabular-nums">{num(p.availableStock)}</p>
            <p className="text-xs text-muted-foreground">Available (excludes reserved, quarantined, recalled and expired)</p>
            <p className="mt-3 text-xs text-muted-foreground">Last updated {dateTime(p.updatedAt)}</p>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function ProductBatches({ productId }: { productId: string }) {
  const q = batches.useList({ productId, limit: 50, sort: "expiresAt" })
  return (
    <DataTable
      query={q}
      columns={[
        { key: "batch", header: "Batch", cell: (b) => <span className="font-mono">{b.batchNumber}</span> },
        { key: "wh", header: "Warehouse", cell: (b) => b.warehouse.name },
        { key: "mfg", header: "Mfg", hideOnMobile: true, cell: (b) => date(b.manufacturedAt) },
        { key: "exp", header: "Expiry", cell: (b) => date(b.expiresAt) },
        { key: "avail", header: "Available", align: "right", cell: (b) => num(b.available) },
        { key: "res", header: "Reserved", align: "right", hideOnMobile: true, cell: (b) => num(b.reserved) },
        { key: "st", header: "Status", cell: (b) => <StatusBadge status={b.status} /> },
      ]}
      empty={{ title: "No batches", description: "Receive stock in Inventory to create batches." }}
    />
  )
}

function ProductPriceHistory({ productId }: { productId: string }) {
  const q = priceHistory.useList({ productId, limit: 50 })
  return (
    <DataTable
      query={q}
      columns={[
        { key: "d", header: "Changed", cell: (h) => dateTime(h.createdAt) },
        { key: "from", header: "Previous", align: "right", cell: (h) => money(h.previousPrice) },
        { key: "to", header: "New", align: "right", cell: (h) => money(h.newPrice) },
        { key: "eff", header: "Effective", cell: (h) => date(h.effectiveFrom) },
        { key: "by", header: "By", hideOnMobile: true, cell: (h) => h.changedBy.name },
        { key: "r", header: "Reason", hideOnMobile: true, cell: (h) => h.reason ?? "—" },
      ]}
      empty={{ title: "No price changes recorded" }}
    />
  )
}

export default function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = products.useOne(id)
  const router = useRouter()
  const remove = products.useRemove({ success: "Product deleted", onSuccess: () => router.push("/products") })
  const submit = products.useAction("submit-for-approval", { success: "Submitted for approval" })

  return (
    <QueryBoundary query={q}>
      {(p) => (
        <>
          <PageHeader
            title={<span className="flex flex-wrap items-center gap-2">{p.name} <StatusBadge status={p.status} /></span>}
            description={`${p.genericName} · ${p.strength} · ${p.brandName}`}
            actions={
              <Can permission={PERMISSIONS.productsWrite}>
                {(p.status === "draft" || p.status === "rejected") && (
                  <Button variant="outline" onClick={() => submit.mutate({ id: p.id })} disabled={submit.isPending}><Send /> Submit for approval</Button>
                )}
                <Button asChild variant="outline"><Link href={`/products/new?duplicate=${p.id}`}><Copy /> Duplicate</Link></Button>
                <Button asChild><Link href={`/products/${p.id}/edit`}><Pencil /> Edit</Link></Button>
                <ConfirmDialog
                  title="Delete product?"
                  description="Products with order history are archived instead. Historical orders keep their original prices."
                  destructive confirmLabel="Delete"
                  onConfirm={() => remove.mutateAsync(p.id)}
                  trigger={<Button variant="ghost" size="icon" aria-label="Delete product"><Trash2 /></Button>}
                />
              </Can>
            }
          />
          {p.status === "rejected" && p.rejectionReason && (
            <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <b>Rejected by compliance:</b> {p.rejectionReason}
            </div>
          )}
          <Tabs defaultValue="overview">
            <TabsList>
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="batches">Batches</TabsTrigger>
              <TabsTrigger value="prices">Price history</TabsTrigger>
            </TabsList>
            <TabsContent value="overview" className="mt-4"><Overview p={p} /></TabsContent>
            <TabsContent value="batches" className="mt-4"><ProductBatches productId={p.id} /></TabsContent>
            <TabsContent value="prices" className="mt-4"><ProductPriceHistory productId={p.id} /></TabsContent>
          </Tabs>
        </>
      )}
    </QueryBoundary>
  )
}
