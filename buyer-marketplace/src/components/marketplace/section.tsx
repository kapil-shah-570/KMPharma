import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { cn } from "@/lib/utils"

export function Section({ title, description, href, children, className }: { title: string; description?: string; href?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("mx-auto max-w-7xl px-4 py-10", className)} aria-labelledby={title.replace(/\s+/g, "-").toLowerCase()}>
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h2 id={title.replace(/\s+/g, "-").toLowerCase()} className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{title}</h2>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {href && <Link href={href} className="group inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-sm font-medium text-primary ring-1 ring-brand-100 transition-colors hover:bg-brand-50">View all <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" /></Link>}
      </div>
      {children}
    </section>
  )
}
