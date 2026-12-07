"use client"

import Link from "next/link"
import { Suspense } from "react"
import { Copy, MoreHorizontal, Pencil, Plus, Send, Trash2, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { DataTable, type Column } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { products, useCategories } from "@/features/products/api"
import { useListParams } from "@/hooks/use-list-params"
import { money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { Product } from "@/types/domain"
import { SmartImage } from "@/components/common/smart-image"

function ProductsTable() {
  const { params, setParams } = useListParams({ sort: "-updatedAt" })
  const list = products.useList(params)
  const categories = useCategories()
  const remove = products.useRemove({ success: "Product deleted" })
  const bulk = products.useCollectionAction<{ ids: string[]; action: string; value?: string }>("bulk", { success: "Bulk update applied" })

  const columns: Column<Product>[] = [
    {
      key: "name", header: "Product", sort: "name",
      cell: (p) => (
        <div className="flex min-w-56 items-center gap-3">
          {p.images[0] ? (
            // eslint-disable-next-line @next/next/no-img-element
            <SmartImage src={p.images[0].url} alt="" width={40} height={40} sizes="40px" className="size-10 rounded-md border object-cover" />
          ) : (
            <div className="size-10 rounded-md border bg-muted" />
          )}
          <div className="min-w-0">
            <Link href={`/products/${p.id}`} className="block truncate font-medium hover:underline">{p.name}</Link>
            <p className="truncate text-xs text-muted-foreground">{p.genericName} · {p.strength} · {p.dosageForm}</p>
          </div>
        </div>
      ),
    },
    { key: "sku", header: "SKU", sort: "sku", hideOnMobile: true, cell: (p) => <span className="font-mono text-xs">{p.sku}</span> },
    { key: "category", header: "Category", hideOnMobile: true, cell: (p) => p.category.name },
    { key: "price", header: "Wholesale", sort: "wholesalePrice", align: "right", cell: (p) => (
      <span className="inline-flex flex-col items-end tabular-nums leading-tight">
        <span className="font-medium">{money(p.wholesalePrice)}</span>
        {p.mrp && p.mrp > p.wholesalePrice ? <span className="text-xs text-muted-foreground"><s>{money(p.mrp)}</s> <b className="text-emerald-700 dark:text-emerald-400">{Math.round((1 - p.wholesalePrice / p.mrp) * 100)}% off</b></span> : null}
      </span>
    ) },
    { key: "stock", header: "Available", sort: "availableStock", align: "right", hideOnMobile: true, cell: (p) => <span className="tabular-nums">{num(p.availableStock)}</span> },
    { key: "status", header: "Status", cell: (p) => <StatusBadge status={p.status} /> },
    {
      key: "actions", header: <span className="sr-only">Actions</span>, align: "right",
      cell: (p) => (
        <Can permission={PERMISSIONS.productsWrite}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions for ${p.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild><Link href={`/products/${p.id}/edit`}><Pencil /> Edit</Link></DropdownMenuItem>
              <DropdownMenuItem asChild><Link href={`/products/new?duplicate=${p.id}`}><Copy /> Duplicate</Link></DropdownMenuItem>
              {(p.status === "draft" || p.status === "rejected") && (
                <DropdownMenuItem onClick={() => bulk.mutate({ ids: [p.id], action: "submit_for_approval" })}><Send /> Submit for approval</DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <ConfirmDialog
                title={`Delete ${p.name}?`}
                description="Products with order history are archived instead of deleted. Historical orders are not affected."
                destructive confirmLabel="Delete"
                onConfirm={() => remove.mutateAsync(p.id)}
                trigger={<DropdownMenuItem variant="destructive" onSelect={(e) => e.preventDefault()}><Trash2 /> Delete</DropdownMenuItem>}
              />
            </DropdownMenuContent>
          </DropdownMenu>
        </Can>
      ),
    },
  ]

  return (
    <>
      <DataToolbar
        params={params}
        setParams={setParams}
        searchPlaceholder="Search name, generic, SKU, GTIN…"
        filters={[
          { key: "status", label: "Status", options: opts(["draft", "pending_approval", "active", "inactive", "rejected", "discontinued"]) },
          { key: "categoryId", label: "Category", options: (categories.data ?? []).map((c) => ({ value: c.id, label: c.name })) },
          { key: "prescriptionClass", label: "Prescription types", options: opts(["otc", "prescription", "controlled", "narcotic"]) },
          { key: "availability", label: "Availability", options: opts(["in_stock", "out_of_stock", "made_to_order", "discontinued"]) },
        ]}
      >
        <ExportButton onExport={(f) => products.exportFile(params, f)} />
      </DataToolbar>
      <DataTable
        columns={columns}
        query={list}
        params={params}
        setParams={setParams}
        rowHref={(p) => `/products/${p.id}`}
        selectable
        bulkActions={(rows, clear) => (
          <Can permission={PERMISSIONS.productsWrite}>
            <Button size="sm" variant="outline" onClick={() => bulk.mutate({ ids: rows.map((r) => r.id), action: "submit_for_approval" }, { onSuccess: clear })}>Submit for approval</Button>
            <Button size="sm" variant="outline" onClick={() => bulk.mutate({ ids: rows.map((r) => r.id), action: "set_status", value: "inactive" }, { onSuccess: clear })}>Deactivate</Button>
            <Button size="sm" variant="outline" onClick={() => bulk.mutate({ ids: rows.map((r) => r.id), action: "set_status", value: "active" }, { onSuccess: clear })}>Activate</Button>
            <Button size="sm" variant="outline" onClick={() => bulk.mutate({ ids: rows.map((r) => r.id), action: "set_availability", value: "out_of_stock" }, { onSuccess: clear })}>Mark out of stock</Button>
          </Can>
        )}
        empty={{
          title: "No products yet",
          description: "Add your first product or import your catalog from a spreadsheet.",
          action: <Can permission={PERMISSIONS.productsWrite}><Button asChild><Link href="/products/new"><Plus /> Add product</Link></Button></Can>,
        }}
      />
    </>
  )
}

export default function ProductsPage() {
  return (
    <>
      <PageHeader
        title="Products"
        description="Manage your catalog, variants and marketplace approval status."
        actions={
          <Can permission={PERMISSIONS.productsWrite}>
            <Button asChild variant="outline"><Link href="/products/import"><Upload /> Bulk import</Link></Button>
            <Button asChild><Link href="/products/new"><Plus /> Add product</Link></Button>
          </Can>
        }
      />
      <Suspense><ProductsTable /></Suspense>
    </>
  )
}
