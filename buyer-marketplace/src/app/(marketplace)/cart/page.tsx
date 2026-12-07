"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { AlertTriangle, FileText, Loader2, ShoppingCart, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState, ErrorState } from "@/components/common/states"
import { ProductImage } from "@/components/marketplace/product-image"
import { QuantityInput } from "@/components/marketplace/quantity-input"
import { VerifiedBadge } from "@/components/marketplace/verified-badge"
import { GuestCartLines, GuestCartSummary } from "@/components/marketplace/guest-cart"
import { useCartMode, useLocalCart } from "@/features/cart/local-cart"
import { useCart, useClearCart, useRemoveCartItem, useUpdateCartItem } from "@/features/cart/api"
import { useApiMutation } from "@/lib/api/resource"
import { api } from "@/lib/api/client"
import { money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { useCan } from "@/stores/auth-store"
import type { PurchaseOrder } from "@/types/domain"

function CartView() {
  const cart = useCart()
  const update = useUpdateCartItem()
  const remove = useRemoveCartItem()
  const clear = useClearCart()
  const router = useRouter()
  const can = useCan()
  const toPo = useApiMutation(() => api.post<PurchaseOrder>("/buyer/purchase-orders/from-cart"), {
    success: "Purchase order draft created from cart",
    invalidate: ["purchase-orders"],
    onSuccess: (po) => router.push(`/account/purchase-orders/${po.id}`),
  })
  const c = cart.data

  if (cart.isLoading) return <div className="grid gap-6 lg:grid-cols-[1fr_360px]"><Skeleton className="h-96" /><Skeleton className="h-64" /></div>
  if (cart.error) return <ErrorState error={cart.error} onRetry={() => cart.refetch()} />
  if (!c || c.groups.length === 0) return <EmptyState icon={ShoppingCart} title="Your cart is empty" description="Browse verified suppliers or reorder from your purchase history." action={<div className="flex gap-2"><Button asChild><Link href="/search">Browse products</Link></Button><Button asChild variant="outline"><Link href="/account/reorder">Smart reorder</Link></Button></div>} />

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-4">
        {!c.validation.valid && (
          <div role="alert" className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4" /> Resolve these before checkout</p>
            <ul className="list-disc pl-6">{c.validation.issues.map((i, idx) => <li key={idx}>{i.message}</li>)}</ul>
          </div>
        )}
        {c.groups.map((g) => (
          <Card key={g.supplier.id} className="gap-0 py-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-4 py-3">
              <Link href={`/suppliers/${g.supplier.slug}`} className="flex items-center gap-1.5 font-medium hover:underline">{g.supplier.name} <VerifiedBadge verified={g.supplier.verified} label={false} /></Link>
              <span className="text-xs text-muted-foreground">{g.deliveryEstimateDays ? `Delivers in ${g.deliveryEstimateDays.min}–${g.deliveryEstimateDays.max} days` : ""}</span>
            </div>
            {!g.meetsMinimum && g.minOrderValue && <p className="flex items-center gap-1.5 bg-amber-50 px-4 py-2 text-xs text-amber-900"><AlertTriangle className="size-3.5" /> Add {money(g.minOrderValue - g.subtotal, c.currency)} more to meet this supplier&apos;s minimum order of {money(g.minOrderValue, c.currency)}.</p>}
            <ul className="divide-y">
              {g.items.map((i) => (
                <li key={i.id} className="grid grid-cols-[64px_minmax(0,1fr)] gap-3 p-4 sm:grid-cols-[72px_minmax(0,1fr)_auto_140px_auto] sm:items-center">
                  <Link href={`/products/${i.product.slug}`} className="row-span-3 block size-16 overflow-hidden rounded-xl bg-brand-50 ring-1 ring-brand-100 sm:row-span-1 sm:size-[72px] dark:bg-accent dark:ring-border"><ProductImage src={i.product.imageUrl} name={i.product.name} form={i.product.dosageForm} imgClassName="p-1.5" /></Link>
                  <div className="min-w-0">
                    <Link href={`/products/${i.product.slug}`} className="font-medium hover:underline">{i.product.name}{i.variantName ? ` · ${i.variantName}` : ""}</Link>
                    <p className="text-xs text-muted-foreground">{i.product.strength} · {i.product.dosageForm} · {i.product.packageSize} · MOQ {num(i.minOrderQty)}</p>
                    {i.appliedOffers.length > 0 && <p className="text-xs text-emerald-700">{i.appliedOffers.join(" · ")}</p>}
                    {i.priceChanged && <p className="text-xs text-amber-700">Price changed from {money(i.priceChanged.from, c.currency)} to {money(i.priceChanged.to, c.currency)}</p>}
                    {i.issues.map((m) => <p key={m} className="text-xs text-destructive">{m}</p>)}
                  </div>
                  <QuantityInput value={i.quantity} min={i.minOrderQty} max={i.maxOrderQty ?? i.availableQty} disabled={update.isPending} onChange={(q) => q !== i.quantity && q >= i.minOrderQty && update.mutate({ itemId: i.id, quantity: q })} />
                  <div className="text-right text-sm tabular-nums">
                    <p className="font-semibold">{money(i.total, c.currency)}</p>
                    <p className="text-xs text-muted-foreground">{money(i.unitPrice, c.currency)} / unit</p>
                    {i.discount > 0 && <p className="text-xs text-emerald-700">−{money(i.discount, c.currency)}</p>}
                    {i.freeQty > 0 && <p className="text-xs text-emerald-700">+{num(i.freeQty)} free</p>}
                  </div>
                  <Button variant="ghost" size="icon" aria-label={`Remove ${i.product.name}`} onClick={() => remove.mutate(i.id)} disabled={remove.isPending}><Trash2 /></Button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 border-t px-4 py-3 text-sm tabular-nums">
              <span className="text-muted-foreground">Subtotal {money(g.subtotal, c.currency)}</span>
              {g.discount > 0 && <span className="text-emerald-700">Discount −{money(g.discount, c.currency)}</span>}
              <span className="text-muted-foreground">Tax {money(g.tax, c.currency)}</span>
              <span className="font-semibold">Supplier total {money(g.total, c.currency)}</span>
            </div>
          </Card>
        ))}
        <ConfirmDialog title="Clear cart?" description="All items will be removed." destructive confirmLabel="Clear cart" onConfirm={() => clear.mutateAsync(undefined)} trigger={<Button variant="ghost" size="sm"><Trash2 /> Clear cart</Button>} />
      </div>
      <Card className="h-fit lg:sticky lg:top-[calc(var(--site-header-h,0px)+1.5rem)]">
        <CardHeader><CardTitle className="text-base">Order summary</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Items ({c.itemCount}) from {c.groups.length} supplier(s)</dt><dd className="tabular-nums">{money(c.totals.subtotal, c.currency)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Discounts</dt><dd className="tabular-nums text-emerald-700">−{money(c.totals.discount, c.currency)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Tax</dt><dd className="tabular-nums">{money(c.totals.tax, c.currency)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Shipping</dt><dd className="text-xs text-muted-foreground">At checkout</dd></div>
            <div className="flex justify-between border-t pt-2 text-base font-semibold"><dt>Estimated total</dt><dd className="tabular-nums">{money(c.totals.total, c.currency)}</dd></div>
          </dl>
          <Button className="w-full" size="lg" disabled={!c.validation.valid} onClick={() => router.push("/checkout")}>Proceed to checkout</Button>
          {can(PERMISSIONS.poCreate) && <Button variant="outline" className="w-full" disabled={toPo.isPending} onClick={() => toPo.mutate(undefined)}>{toPo.isPending ? <Loader2 className="animate-spin" /> : <FileText />} Save as purchase order draft</Button>}
          <p className="text-xs text-muted-foreground">Prices, discounts and stock are re-validated by the marketplace when you check out. One checkout creates separate orders for each supplier.</p>
        </CardContent>
      </Card>
    </div>
  )
}

function GuestCartView() {
  const count = useLocalCart((s) => s.items.length)
  if (!count) return <EmptyState icon={ShoppingCart} title="Your cart is empty" description="Add products from any verified supplier. Everything goes into one cart, and prices are calculated when you sign in." action={<Button asChild><Link href="/search">Browse products</Link></Button>} />
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <GuestCartLines roomy />
      <Card className="h-fit lg:sticky lg:top-[calc(var(--site-header-h,0px)+1.5rem)]">
        <CardHeader><CardTitle className="text-base">Cart summary</CardTitle></CardHeader>
        <CardContent><GuestCartSummary /></CardContent>
      </Card>
    </div>
  )
}

export default function CartPage() {
  const { mode } = useCartMode()
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Your cart</h1>
        <p className="mt-1 text-sm text-muted-foreground">Products from every supplier in one cart. One checkout creates a separate order for each supplier.</p>
      </div>
      {mode === "server" ? <CartView /> : mode === "guest" ? <GuestCartView /> : mode === "blocked" ? (
        <EmptyState icon={ShoppingCart} title="Purchasing isn't available" description="Your account can't purchase right now. Contact your organization owner or support." />
      ) : <div className="grid gap-6 lg:grid-cols-[1fr_360px]"><Skeleton className="h-96" /><Skeleton className="h-64" /></div>}
    </div>
  )
}
