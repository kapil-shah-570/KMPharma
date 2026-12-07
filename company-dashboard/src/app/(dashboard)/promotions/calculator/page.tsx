"use client"

import { useState } from "react"
import { Calculator, Loader2, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/common/page-header"
import { EmptyState } from "@/components/common/states"
import { CustomerPicker, ProductPicker } from "@/components/shared/pickers"
import { usePreviewDiscount } from "@/features/promotions/api"
import { BUYER_CATEGORIES } from "@/features/pricing/schema"
import { money, num } from "@/lib/format"

export default function DiscountCalculatorPage() {
  const [lines, setLines] = useState<{ productId: string; label?: string; quantity: number }[]>([{ productId: "", quantity: 10 }])
  const [customerId, setCustomerId] = useState<string>()
  const [buyerCategory, setBuyerCategory] = useState<string>("all")
  const preview = usePreviewDiscount()
  const valid = lines.every((l) => l.productId && l.quantity > 0)
  const d = preview.data

  return (
    <>
      <PageHeader title="Discount calculator" description="See exactly what a buyer pays after price rules, contracts, active promotions and tax." />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Order scenario</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label>Customer (optional)</Label><CustomerPicker value={customerId} onChange={(id) => setCustomerId(id)} /></div>
              <div className="space-y-2">
                <Label>Buyer category</Label>
                <Select value={buyerCategory} onValueChange={setBuyerCategory} disabled={!!customerId}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Any</SelectItem>
                    {BUYER_CATEGORIES.map((b) => <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Products</Label>
              {lines.map((l, i) => (
                <div key={i} className="grid grid-cols-[1fr_100px_auto] gap-2">
                  <ProductPicker value={l.productId} valueLabel={l.label} onChange={(id, p) => setLines((x) => x.map((y, j) => (j === i ? { ...y, productId: id, label: p?.name } : y)))} />
                  <Input type="number" min={1} aria-label="Quantity" value={l.quantity} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, quantity: Number(e.target.value) } : y)))} />
                  <Button variant="ghost" size="icon" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button>
                </div>
              ))}
              <Button variant="outline" size="sm" onClick={() => setLines((x) => [...x, { productId: "", quantity: 10 }])}><Plus /> Add product</Button>
            </div>
            <Button
              disabled={!valid || preview.isPending}
              onClick={() => preview.mutate({ customerId, buyerCategory: buyerCategory === "all" || customerId ? undefined : buyerCategory, lines: lines.map(({ productId, quantity }) => ({ productId, quantity })) })}
            >
              {preview.isPending ? <Loader2 className="animate-spin" /> : <Calculator />} Calculate
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Result</CardTitle></CardHeader>
          <CardContent>
            {!d ? <EmptyState icon={Calculator} title="Run a calculation" description="Add products and quantities, then calculate." /> : (
              <div className="space-y-4">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader><TableRow><TableHead>Product</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Unit</TableHead><TableHead className="text-right">Discount</TableHead><TableHead className="text-right">Tax</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {d.lines.map((l) => (
                        <TableRow key={l.productId}>
                          <TableCell className="font-medium">{l.name}</TableCell>
                          <TableCell className="text-right tabular-nums">{num(l.qty)}{l.freeQty > 0 && <span className="block text-xs text-emerald-700">+{num(l.freeQty)} free</span>}</TableCell>
                          <TableCell className="text-right tabular-nums">{money(l.unitPrice)}</TableCell>
                          <TableCell className="text-right tabular-nums text-emerald-700">−{money(l.discount)}</TableCell>
                          <TableCell className="text-right tabular-nums">{money(l.tax)}</TableCell>
                          <TableCell className="text-right font-medium tabular-nums">{money(l.total)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <dl className="ml-auto max-w-xs space-y-1 text-sm">
                  <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{money(d.subtotal)}</dd></div>
                  <div className="flex justify-between"><dt>Discount</dt><dd className="tabular-nums text-emerald-700">−{money(d.discount)}</dd></div>
                  <div className="flex justify-between"><dt>Tax</dt><dd className="tabular-nums">{money(d.tax)}</dd></div>
                  <div className="flex justify-between border-t pt-1 text-base font-semibold"><dt>Total</dt><dd className="tabular-nums">{money(d.total)}</dd></div>
                </dl>
                {d.warnings.map((w) => <p key={w} className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{w}</p>)}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  )
}
