"use client"

import { Suspense, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useQuery } from "@tanstack/react-query"
import { differenceInSeconds, parseISO } from "date-fns"
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Clock, CreditCard, Loader2, MapPin, ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { EmptyState, ErrorState } from "@/components/common/states"
import { VerifiedBadge } from "@/components/marketplace/verified-badge"
import { SessionGate } from "@/features/auth/session-gate"
import { useCheckoutSession, usePlaceOrder, useStartCheckout, useUpdateCheckout } from "@/features/checkout/api"
import { api } from "@/lib/api/client"
import { money, num } from "@/lib/format"
import { isPaymentRedirect } from "@/lib/safe-url"
import { PERMISSIONS } from "@/lib/permissions"
import { cn } from "@/lib/utils"
import { useCan } from "@/stores/auth-store"
import type { Branch, CheckoutSession, DeliveryAddress } from "@/types/domain"

const STEPS = ["Delivery", "Review suppliers", "Payment", "Confirm"] as const

function Countdown({ until, onExpire }: { until: string; onExpire: () => void }) {
  const calc = () => differenceInSeconds(parseISO(until), new Date())
  const [left, setLeft] = useState(calc)
  // Keep the latest callback in a ref so an inline arrow from the parent doesn't restart the interval every render.
  const onExpireRef = useRef(onExpire)
  useEffect(() => { onExpireRef.current = onExpire }, [onExpire])
  useEffect(() => {
    let fired = false
    const tick = () => {
      const l = calc()
      setLeft(l)
      if (l <= 0 && !fired) { fired = true; clearInterval(t); onExpireRef.current() }
    }
    const t = setInterval(tick, 1000)
    tick()
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [until])
  const m = Math.max(0, Math.floor(left / 60)), sec = Math.max(0, left % 60)
  return <span role="timer" className={cn("inline-flex items-center gap-1 tabular-nums", left < 120 && "font-semibold text-destructive")}><Clock className="size-3.5" /> Stock reserved for {m}:{String(sec).padStart(2, "0")}</span>
}

function Summary({ s }: { s: CheckoutSession }) {
  return (
    <Card className="h-fit lg:sticky lg:top-36">
      <CardHeader><CardTitle className="text-base">Order total</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {s.groups.map((g) => <div key={g.supplier.id} className="flex justify-between gap-2"><span className="truncate text-muted-foreground">{g.supplier.name}</span><span className="tabular-nums">{money(g.total, s.currency)}</span></div>)}
        <dl className="space-y-1 border-t pt-3">
          <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd className="tabular-nums">{money(s.totals.subtotal, s.currency)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Discounts</dt><dd className="tabular-nums text-emerald-700">−{money(s.totals.discount, s.currency)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Tax</dt><dd className="tabular-nums">{money(s.totals.tax, s.currency)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Shipping</dt><dd className="tabular-nums">{money(s.totals.shipping, s.currency)}</dd></div>
          <div className="flex justify-between border-t pt-2 text-base font-semibold"><dt>Total</dt><dd className="tabular-nums">{money(s.totals.total, s.currency)}</dd></div>
        </dl>
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 size-3.5 shrink-0" /> All amounts are calculated and confirmed by the marketplace.</p>
      </CardContent>
    </Card>
  )
}

function Checkout() {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const can = useCan()
  const sessionId = sp.get("session") ?? undefined
  const start = useStartCheckout()
  const started = useRef(false)
  const session = useCheckoutSession(sessionId)
  const update = useUpdateCheckout(sessionId ?? "")
  const place = usePlaceOrder(sessionId ?? "")
  const [step, setStep] = useState(0)
  const [expired, setExpired] = useState(false)
  const [payment, setPayment] = useState<string>("")
  const [provider, setProvider] = useState<string>("")
  const [useCredit, setUseCredit] = useState<string[]>([])
  const [poRef, setPoRef] = useState("")
  const [terms, setTerms] = useState(false)
  const [notes, setNotes] = useState<Record<string, string>>({})

  const s = session.data
  const branches = useQuery({ queryKey: ["branches", "active"], queryFn: () => api.list<Branch>("/buyer/branches", { status: "active", limit: 100 }) })
  const addresses = useQuery({ queryKey: ["addresses", s?.branchId], queryFn: () => api.list<DeliveryAddress>("/buyer/addresses", { branchId: s!.branchId, limit: 50 }), enabled: !!s?.branchId })

  function begin() {
    start.mutate({}, { onSuccess: (ns) => { setExpired(false); router.replace(`${pathname}?session=${ns.id}`) } })
  }
  useEffect(() => {
    if (!sessionId && !started.current) { started.current = true; begin() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  const creditBySupplier = useMemo(() => Object.fromEntries((s?.credit ?? []).map((c) => [c.supplierId, c])), [s?.credit])

  if (!can(PERMISSIONS.purchase)) return <EmptyState title="You don't have purchasing permission" description="Ask your organization owner to grant you purchase access." />
  if (start.isPending || (sessionId && session.isLoading)) return <div className="grid gap-6 lg:grid-cols-[1fr_340px]"><Skeleton className="h-96" /><Skeleton className="h-64" /></div>
  if (start.error && !sessionId) return <ErrorState error={start.error} onRetry={begin} />
  if (session.error) return <ErrorState error={session.error} onRetry={begin} />
  if (!s) return null
  if (expired) return <EmptyState icon={Clock} title="Your stock reservation expired" description="Prices and availability may have changed. Start checkout again to re-reserve stock." action={<Button onClick={begin}>Restart checkout</Button>} />

  const selectedPayment = s.paymentOptions.find((p) => p.method === payment)
  const creditCoversAll = s.groups.every((g) => useCredit.includes(g.supplier.id))
  const paymentValid = payment === "credit" ? creditCoversAll : !!selectedPayment?.available && (!selectedPayment.providers?.length || !!provider)
  const blocking = s.issues.length > 0

  function next() { setStep((x) => Math.min(x + 1, STEPS.length - 1)); window.scrollTo({ top: 0 }) }

  function submit() {
    place.mutate(
      { paymentMethod: payment, provider: provider || undefined, useCreditFor: payment === "credit" ? s!.groups.map((g) => g.supplier.id) : useCredit, poReference: poRef || undefined, acceptTerms: true },
      {
        onSuccess: (r) => {
          if (isPaymentRedirect(r.payment?.redirectUrl)) window.location.href = r.payment.redirectUrl
          else router.replace(`/checkout/success?checkout=${r.checkoutId}`)
        },
      },
    )
  }

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <ol className="flex flex-wrap items-center gap-2 text-sm" aria-label="Checkout steps">
          {STEPS.map((t, i) => (
            <li key={t} className="flex items-center gap-2">
              <button type="button" disabled={i > step} onClick={() => setStep(i)} aria-current={i === step ? "step" : undefined} className={cn("flex items-center gap-2 rounded-full px-3 py-1", i === step ? "bg-primary text-primary-foreground" : i < step ? "bg-accent text-accent-foreground" : "text-muted-foreground")}>
                {i < step ? <Check className="size-3.5" /> : <span className="tabular-nums">{i + 1}</span>} {t}
              </button>
              {i < STEPS.length - 1 && <ChevronRight className="size-4 text-muted-foreground" />}
            </li>
          ))}
        </ol>
        <p className="text-sm text-muted-foreground"><Countdown until={s.reservedUntil} onExpire={() => setExpired(true)} /></p>
      </div>

      {s.issues.length > 0 && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <p className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4" /> Some items need attention</p>
          <ul className="mt-1 list-disc pl-6">{s.issues.map((i, idx) => <li key={idx}>{i.message}</li>)}</ul>
          <Button asChild size="sm" variant="outline" className="mt-2"><Link href="/cart">Edit cart</Link></Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          {step === 0 && (
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2 text-base"><MapPin className="size-4" /> Branch & delivery address</CardTitle></CardHeader>
              <CardContent className="space-y-5">
                <div className="space-y-2">
                  <Label>Ordering branch</Label>
                  <Select value={s.branchId} onValueChange={(v) => update.mutate({ branchId: v })}>
                    <SelectTrigger className="w-full"><SelectValue placeholder="Select branch" /></SelectTrigger>
                    <SelectContent>{branches.data?.items.map((b) => <SelectItem key={b.id} value={b.id}>{b.name} ({b.code})</SelectItem>)}</SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">Purchases, invoices and inventory are recorded against this branch.</p>
                </div>
                <div className="space-y-2">
                  <Label>Delivery address</Label>
                  {addresses.isLoading ? <Skeleton className="h-20" /> : (
                    <RadioGroup value={s.addressId} onValueChange={(v) => update.mutate({ addressId: v })} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {addresses.data?.items.map((a) => (
                        <label key={a.id} className={cn("flex cursor-pointer gap-3 rounded-lg border p-3 text-sm", s.addressId === a.id && "border-primary bg-accent/40")}>
                          <RadioGroupItem value={a.id} className="mt-0.5" />
                          <span><b>{a.label}</b><br />{[a.line1, a.city, a.district, a.province].filter(Boolean).join(", ")}<br /><span className="text-muted-foreground">{a.contactName} · {a.contactPhone}</span></span>
                        </label>
                      ))}
                    </RadioGroup>
                  )}
                  {addresses.data?.items.length === 0 && <p className="text-sm text-muted-foreground">No delivery addresses for this branch. <Link href="/account/organization/branches" className="text-primary hover:underline">Add one</Link></p>}
                </div>
                <div className="flex justify-end"><Button onClick={next} disabled={!s.branchId || !s.addressId || update.isPending}>{update.isPending && <Loader2 className="animate-spin" />} Continue <ChevronRight /></Button></div>
              </CardContent>
            </Card>
          )}

          {step === 1 && (
            <>
              {s.groups.map((g) => (
                <Card key={g.supplier.id} className="gap-0 py-0">
                  <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-4 py-3">
                    <p className="flex items-center gap-1.5 font-medium">{g.supplier.name} <VerifiedBadge verified={g.supplier.verified} label={false} /></p>
                    <span className="text-sm font-semibold tabular-nums">{money(g.total, s.currency)}</span>
                  </div>
                  <ul className="divide-y text-sm">
                    {g.items.map((i) => (
                      <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                        <span className="min-w-0"><b>{i.product.name}</b> <span className="text-muted-foreground">× {num(i.quantity)}{i.freeQty ? ` (+${num(i.freeQty)} free)` : ""}</span></span>
                        <span className="text-right tabular-nums">{money(i.unitPrice, s.currency)} / unit{i.discount > 0 && <span className="ml-2 text-emerald-700">−{money(i.discount, s.currency)}</span>}<span className="ml-2 text-muted-foreground">tax {money(i.tax, s.currency)}</span><b className="ml-3">{money(i.total, s.currency)}</b></span>
                      </li>
                    ))}
                  </ul>
                  <div className="grid grid-cols-1 gap-3 border-t p-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Shipping</Label>
                      <Select value={g.selectedShippingId} onValueChange={(v) => update.mutate({ shipping: [{ supplierId: g.supplier.id, optionId: v }] })}>
                        <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>{g.shippingOptions.map((o) => <SelectItem key={o.id} value={o.id}>{o.label} · {o.days.min}–{o.days.max} days · {o.cost ? money(o.cost, s.currency) : "Free"}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs" htmlFor={`n-${g.supplier.id}`}>Note to supplier</Label>
                      <Textarea id={`n-${g.supplier.id}`} rows={1} value={notes[g.supplier.id] ?? g.notes ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [g.supplier.id]: e.target.value }))} onBlur={(e) => update.mutate({ notes: [{ supplierId: g.supplier.id, notes: e.target.value }] })} placeholder="Delivery window, min. shelf life…" />
                    </div>
                  </div>
                  <div className="flex flex-wrap justify-end gap-x-5 border-t px-4 py-2 text-xs tabular-nums text-muted-foreground">
                    <span>Subtotal {money(g.subtotal, s.currency)}</span><span className="text-emerald-700">Discount −{money(g.discount, s.currency)}</span><span>Tax {money(g.tax, s.currency)}</span><span>Shipping {money(g.shipping, s.currency)}</span>
                  </div>
                </Card>
              ))}
              <div className="flex justify-between">
                <Button variant="outline" onClick={() => setStep(0)}><ChevronLeft /> Back</Button>
                <Button onClick={next} disabled={blocking || update.isPending}>Continue <ChevronRight /></Button>
              </div>
            </>
          )}

          {step === 2 && (
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2 text-base"><CreditCard className="size-4" /> Payment</CardTitle></CardHeader>
              <CardContent className="space-y-5">
                <RadioGroup value={payment} onValueChange={(v) => { setPayment(v); setProvider("") }} className="space-y-2">
                  {s.paymentOptions.map((o) => (
                    <label key={o.method} className={cn("flex gap-3 rounded-lg border p-3 text-sm", o.available ? "cursor-pointer" : "cursor-not-allowed opacity-60", payment === o.method && "border-primary bg-accent/40")}>
                      <RadioGroupItem value={o.method} disabled={!o.available} className="mt-0.5" />
                      <span className="flex-1"><b>{o.label}</b>{o.description && <span className="block text-muted-foreground">{o.description}</span>}{!o.available && o.unavailableReason && <span className="block text-xs text-destructive">{o.unavailableReason}</span>}</span>
                    </label>
                  ))}
                </RadioGroup>
                {selectedPayment?.providers?.length ? (
                  <div className="space-y-2">
                    <Label>Payment provider</Label>
                    <div className="flex flex-wrap gap-2">{selectedPayment.providers.map((p) => <Button key={p.id} type="button" variant={provider === p.id ? "default" : "outline"} size="sm" onClick={() => setProvider(p.id)}>{p.name}</Button>)}</div>
                  </div>
                ) : null}
                {s.credit.length > 0 && (
                  <div className="space-y-2">
                    <Label>Approved supplier credit</Label>
                    <div className="divide-y rounded-lg border">
                      {s.groups.map((g) => {
                        const c = creditBySupplier[g.supplier.id]
                        const enough = c && c.available >= g.total
                        return (
                          <label key={g.supplier.id} className={cn("flex items-center gap-3 p-3 text-sm", !enough && "opacity-60")}>
                            <Checkbox disabled={!enough} checked={payment === "credit" || useCredit.includes(g.supplier.id)} onCheckedChange={(v) => setUseCredit((u) => (v ? [...u, g.supplier.id] : u.filter((x) => x !== g.supplier.id)))} />
                            <span className="flex-1">{g.supplier.name} — {money(g.total, s.currency)}</span>
                            <span className="text-xs text-muted-foreground">{c ? `${money(c.available, s.currency)} available · ${c.days} days` : "No credit"}</span>
                          </label>
                        )
                      })}
                    </div>
                    {payment === "credit" && !creditCoversAll && <p className="text-xs text-destructive">Credit must cover every supplier when paying fully on credit. Choose another method for the rest.</p>}
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="po">Your PO / reference number (optional)</Label>
                  <Input id="po" value={poRef} maxLength={40} onChange={(e) => setPoRef(e.target.value)} placeholder="e.g. HOSP-PO-2026-118" />
                </div>
                <div className="flex justify-between">
                  <Button variant="outline" onClick={() => setStep(1)}><ChevronLeft /> Back</Button>
                  <Button onClick={next} disabled={!paymentValid}>Review order <ChevronRight /></Button>
                </div>
              </CardContent>
            </Card>
          )}

          {step === 3 && (
            <Card>
              <CardHeader><CardTitle className="text-base">Confirm purchase order</CardTitle></CardHeader>
              <CardContent className="space-y-4 text-sm">
                <p>This creates <b>one purchase order</b> with <b>{s.groups.length} supplier order{s.groups.length > 1 ? "s" : ""}</b>. Each supplier confirms, ships and invoices separately; partial fulfilment is possible.</p>
                <ul className="divide-y rounded-lg border">{s.groups.map((g) => <li key={g.supplier.id} className="flex justify-between px-3 py-2"><span>{g.supplier.name} · {g.items.length} item(s)</span><b className="tabular-nums">{money(g.total, s.currency)}</b></li>)}</ul>
                <p>Payment: <b>{selectedPayment?.label}</b>{provider ? ` via ${selectedPayment?.providers?.find((p) => p.id === provider)?.name}` : ""}{useCredit.length && payment !== "credit" ? ` (credit for ${useCredit.length} supplier(s))` : ""}</p>
                {s.requiresApproval && <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-900"><b>Internal approval required.</b> {s.approvalReason ?? "Your organization's purchase policy requires approval."} Suppliers receive the order after approval.</p>}
                <label className="flex items-start gap-2"><Checkbox checked={terms} onCheckedChange={(v) => setTerms(!!v)} className="mt-0.5" /> I confirm this purchase is for our licensed business use and accept the marketplace purchase terms.</label>
                <div className="flex justify-between">
                  <Button variant="outline" onClick={() => setStep(2)}><ChevronLeft /> Back</Button>
                  <Button size="lg" disabled={!terms || blocking || place.isPending} onClick={submit}>{place.isPending && <Loader2 className="animate-spin" />} {s.requiresApproval ? "Submit for approval" : "Place order"} · {money(s.totals.total, s.currency)}</Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
        <Summary s={s} />
      </div>
    </>
  )
}

export default function CheckoutPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Checkout</h1>
      <SessionGate><Suspense><Checkout /></Suspense></SessionGate>
    </div>
  )
}
