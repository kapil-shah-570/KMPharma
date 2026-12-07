import { Pill, ShieldCheck, Truck, BarChart3 } from "lucide-react"

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const appName = process.env.NEXT_PUBLIC_APP_NAME || "Company Portal"
  return (
    <div className="grid min-h-screen grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="brand-gradient relative hidden flex-col justify-between overflow-hidden p-10 text-brand-100 lg:flex xl:p-14">
        <div className="flex items-center gap-2">
          <div className="flex size-10 items-center justify-center rounded-xl bg-white/15 text-white ring-1 ring-white/25 backdrop-blur"><Pill className="size-5" /></div>
          <span className="text-lg font-semibold text-white">{appName}</span>
        </div>
        <div className="max-w-md space-y-6">
          <h2 className="text-balance text-3xl font-semibold leading-tight text-white xl:text-4xl">Sell to verified pharmacies, hospitals and distributors.</h2>
          <ul className="space-y-3 text-sm">
            {[
              { icon: ShieldCheck, t: "License-verified buyers and sellers only" },
              { icon: Truck, t: "Batch-level inventory with FEFO allocation and cold-chain tracking" },
              { icon: BarChart3, t: "Wholesale pricing, contracts, RFQs and analytics in one place" },
            ].map(({ icon: Icon, t }) => (
              <li key={t} className="flex items-start gap-3 rounded-xl bg-white/8 p-3 ring-1 ring-white/12 backdrop-blur-sm"><span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/15"><Icon className="size-4 text-white" /></span><span className="pt-1.5 text-brand-50">{t}</span></li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-brand-100/80">For licensed manufacturers, pharmaceutical companies and authorized distributors.</p>
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-brand-300/30 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-20 size-80 rounded-full bg-brand-500/30 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(white_1px,transparent_1px),linear-gradient(90deg,white_1px,transparent_1px)] [background-size:32px_32px]" />
      </aside>
      <main className="app-canvas flex min-w-0 items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full min-w-0 max-w-xl rounded-2xl border border-border/70 bg-card p-5 shadow-[var(--shadow-overlay)] sm:p-8">{children}</div>
      </main>
    </div>
  )
}
