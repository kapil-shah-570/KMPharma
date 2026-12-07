import Link from "next/link"
import { Headphones, Mail, MessageSquare, Phone } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { env } from "@/lib/env"

export const metadata = { title: "Support" }

const FAQ = [
  ["Who can buy on the marketplace?", "Licensed retail pharmacies, medical stores, hospitals, clinics, nursing homes, diagnostic centers, healthcare institutions, wholesalers and distributors with verified licenses."],
  ["Why can't I see prices?", "Wholesale prices are visible only to verified buyers, and only for products your license allows you to purchase."],
  ["How long does verification take?", "Usually 1–2 business days after all required licenses are uploaded."],
  ["Can I order from several suppliers at once?", "Yes. One checkout creates a separate sub-order for each supplier, each with its own shipment tracking and invoice."],
  ["How do returns work?", "Request a return or replacement from the order page within the supplier's return window. Returned stock is inspected by the supplier."],
]

export default function SupportPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight"><Headphones className="size-7 text-primary" /> Customer support</h1>
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {env.supportPhone && <Card className="gap-2 p-5"><Phone className="size-5 text-primary" /><p className="font-medium">Call us</p><a href={`tel:${env.supportPhone}`} className="text-sm text-primary hover:underline">{env.supportPhone}</a><p className="text-xs text-muted-foreground">Sun–Fri, 9am–6pm</p></Card>}
        {env.supportEmail && <Card className="gap-2 p-5"><Mail className="size-5 text-primary" /><p className="font-medium">Email</p><a href={`mailto:${env.supportEmail}`} className="text-sm text-primary hover:underline">{env.supportEmail}</a></Card>}
        <Card className="gap-2 p-5"><MessageSquare className="size-5 text-primary" /><p className="font-medium">Support tickets</p><p className="text-sm text-muted-foreground">Registered buyers can raise and track tickets.</p><Button asChild size="sm" className="mt-1 self-start"><Link href="/account/support">Open a ticket</Link></Button></Card>
      </div>
      <h2 className="mt-10 text-xl font-semibold">Frequently asked questions</h2>
      <div className="mt-4 divide-y rounded-xl border">
        {FAQ.map(([q, a]) => <details key={q} className="group p-4"><summary className="cursor-pointer font-medium">{q}</summary><p className="mt-2 text-sm text-muted-foreground">{a}</p></details>)}
      </div>
    </div>
  )
}
