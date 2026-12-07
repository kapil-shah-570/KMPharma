import Link from "next/link"
import { BadgePercent, Pill, ShieldCheck, Truck } from "lucide-react"
import { SiteChrome } from "@/components/marketplace/site-chrome"

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const appName = process.env.NEXT_PUBLIC_APP_NAME || "KM Pharma Marketplace"
  return (
    <SiteChrome className="app-canvas">
      <main id="main" className="mx-auto grid w-full min-w-0 max-w-6xl flex-1 grid-cols-[minmax(0,1fr)] items-start gap-6 px-4 py-8 sm:px-6 sm:py-12 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:gap-10">
        <aside className="brand-gradient relative hidden min-h-[560px] flex-col justify-between overflow-hidden rounded-3xl p-10 text-brand-100 shadow-[var(--shadow-overlay)] lg:sticky lg:top-[calc(var(--site-header-h,0px)+2rem)] lg:flex">
          <Link href="/" className="relative flex items-center gap-2">
            <div className="flex size-10 items-center justify-center rounded-xl bg-white/15 text-white ring-1 ring-white/25 backdrop-blur"><Pill className="size-5" /></div>
            <span className="text-lg font-semibold text-white">{appName}</span>
          </Link>
          <div className="relative max-w-md space-y-6">
            <h2 className="text-balance text-3xl font-semibold leading-tight text-white">Buy genuine medicines directly from verified pharmaceutical companies.</h2>
            <ul className="space-y-3 text-sm">
              {[
                { icon: ShieldCheck, t: "Only licensed manufacturers and authorized distributors" },
                { icon: BadgePercent, t: "Wholesale, contract and bulk pricing for your business type" },
                { icon: Truck, t: "Multi-supplier checkout, RFQs, tracked delivery and cold chain" },
              ].map(({ icon: Icon, t }) => (
                <li key={t} className="flex items-start gap-3 rounded-xl bg-white/8 p-3 ring-1 ring-white/12 backdrop-blur-sm"><span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/15"><Icon className="size-4 text-white" /></span><span className="pt-1.5 text-brand-50">{t}</span></li>
              ))}
            </ul>
          </div>
          <p className="relative text-xs text-brand-100/80">For licensed pharmacies, hospitals, clinics, wholesalers and healthcare institutions.</p>
          <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-brand-300/30 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-20 size-80 rounded-full bg-brand-500/30 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(white_1px,transparent_1px),linear-gradient(90deg,white_1px,transparent_1px)] [background-size:32px_32px]" />
        </aside>
        <div className="mx-auto w-full min-w-0 max-w-xl rounded-2xl border border-border/70 bg-card p-5 shadow-[var(--shadow-overlay)] sm:p-8">{children}</div>
      </main>
    </SiteChrome>
  )
}
