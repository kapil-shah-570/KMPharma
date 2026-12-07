import Link from "next/link"
import { Building2, MapPin } from "lucide-react"
import { Card } from "@/components/ui/card"
import { humanize } from "@/lib/format"
import type { Supplier, SupplierSummary } from "@/types/domain"
import { VerifiedBadge } from "./verified-badge"
import { SmartImage } from "@/components/common/smart-image"

export function SupplierCard({ s }: { s: SupplierSummary | Supplier }) {
  const full = "productCount" in s ? s : undefined
  return (
    <Card className="gap-3 p-4 transition-shadow hover:shadow-md">
      <Link href={`/suppliers/${s.slug}`} className="flex items-center gap-3">
        {s.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <SmartImage src={s.logoUrl} alt="" width={48} height={48} sizes="48px" className="size-12 rounded-lg border object-contain p-1" />
        ) : (
          <span className="flex size-12 items-center justify-center rounded-lg bg-accent text-primary"><Building2 className="size-6" /></span>
        )}
        <div className="min-w-0">
          <p className="truncate font-medium hover:text-primary">{s.name}</p>
          <p className="text-xs text-muted-foreground">{humanize(s.type)}</p>
        </div>
      </Link>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1"><MapPin className="size-3" /> {s.location.city}, {s.location.province}</span>
        <VerifiedBadge verified={s.verified} />
      </div>
      {full && <p className="text-xs text-muted-foreground">{full.productCount} products{full.rating ? ` · ★ ${full.rating.average.toFixed(1)} (${full.rating.count})` : ""}</p>}
    </Card>
  )
}
