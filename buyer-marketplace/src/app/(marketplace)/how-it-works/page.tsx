import Link from "next/link"
import { BadgeCheck, ClipboardCheck, FileSearch, PackageCheck, ShieldCheck, Truck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"

export const metadata = { title: "How it works" }

const BUYER = [
  { icon: ClipboardCheck, t: "Register your organization", d: "Choose your business type and submit registration, PAN/VAT and pharmacy or institutional licenses." },
  { icon: ShieldCheck, t: "Get verified", d: "Compliance verifies your licenses. Your license type determines which product classes (Rx, controlled, narcotic) you can buy." },
  { icon: FileSearch, t: "Discover & add to cart", d: "Search by generic, brand or manufacturer and add products from any verified supplier to a single cart. Prices, MOQ and stock are calculated for you." },
  { icon: PackageCheck, t: "Order, request quotes or reorder", d: "Check out from several suppliers at once, send RFQs for bulk needs, and use approved credit terms. Internal approvals are supported." },
  { icon: Truck, t: "Receive & reconcile", d: "Track each supplier shipment, record goods received with batch and expiry, and match invoices to purchase orders." },
]

export default function HowItWorksPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <h1 className="text-3xl font-semibold tracking-tight">How the marketplace works</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">A regulated B2B channel: only licensed buyers and verified pharmaceutical sellers can transact.</p>
      <ol className="mt-8 space-y-4">
        {BUYER.map((s, i) => (
          <li key={s.t}><Card className="flex-row gap-4 p-5"><span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><s.icon className="size-5" /></span><div><p className="font-semibold">{i + 1}. {s.t}</p><p className="text-sm text-muted-foreground">{s.d}</p></div></Card></li>
        ))}
      </ol>
      <Card className="mt-8 gap-2 bg-accent/40 p-5 text-sm">
        <p className="flex items-center gap-2 font-semibold"><BadgeCheck className="size-4 text-primary" /> Pricing integrity</p>
        <p className="text-muted-foreground">Wholesale prices are shown only to eligible verified buyers. All discounts, taxes and totals are calculated and confirmed by the marketplace at checkout; stock is reserved while you complete your order.</p>
      </Card>
      <div className="mt-8 flex gap-2"><Button asChild><Link href="/register">Register as a buyer</Link></Button><Button asChild variant="outline"><Link href="/search">Browse products</Link></Button></div>
    </div>
  )
}
