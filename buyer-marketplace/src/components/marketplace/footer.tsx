import Link from "next/link"
import { ArrowRight, BadgeCheck, Building2, Lock, Mail, MapPin, Phone, Pill, ShieldCheck, Thermometer, Truck } from "lucide-react"
import { env } from "@/lib/env"

type FooterLink = { href: string; label: string; external?: boolean }

const COLUMNS: { title: string; links: (FooterLink | false)[] }[] = [
  {
    title: "Marketplace",
    links: [
      { href: "/search", label: "Browse products" },
      { href: "/search?offers=true", label: "Wholesale offers" },
      { href: "/suppliers", label: "Verified suppliers" },
      { href: "/account/rfqs/new", label: "Request a quotation" },
    ],
  },
  {
    title: "For buyers",
    links: [
      { href: "/register", label: "Register your business" },
      { href: "/login", label: "Buyer sign in" },
      { href: "/account/orders", label: "Track orders" },
      { href: "/account/reorder", label: "Quick reorder" },
      { href: "/how-it-works", label: "How it works" },
    ],
  },
  {
    title: "For suppliers",
    links: [
      !!env.companyPortalUrl && { href: `${env.companyPortalUrl}/register`, label: "Register as a company", external: true },
      !!env.companyPortalUrl && { href: `${env.companyPortalUrl}/login`, label: "Seller sign in", external: true },
      { href: "/how-it-works", label: "Seller verification" },
    ],
  },
  {
    title: "Support",
    links: [
      { href: "/support", label: "Help center" },
      { href: "/account/support", label: "My tickets" },
      { href: "/account/orders/returns", label: "Returns & disputes" },
    ],
  },
]

const TRUST = [
  { icon: ShieldCheck, title: "License-verified", text: "Every buyer and seller is checked" },
  { icon: Lock, title: "Secure payments", text: "Confirmed with the gateway, never on redirect" },
  { icon: Thermometer, title: "Cold-chain aware", text: "Temperature-sensitive items flagged" },
  { icon: Truck, title: "Tracked delivery", text: "From dispatch to goods receipt" },
]

const linkCls = "text-sidebar-foreground/75 transition-colors hover:text-white"

export function MarketplaceFooter() {
  const year = new Date().getFullYear()
  return (
    <footer className="mt-16 bg-sidebar text-sm text-sidebar-foreground/80">
      {/* Trust strip */}
      <div className="border-b border-white/10">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-4 px-4 py-6 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          {TRUST.map(({ icon: Icon, title, text }) => (
            <div key={title} className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/8 ring-1 ring-white/10"><Icon className="size-5 text-brand-300" /></span>
              <div className="min-w-0">
                <p className="font-semibold text-white">{title}</p>
                <p className="text-xs text-sidebar-foreground/65">{text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-6 gap-y-10 px-4 py-12 sm:px-6 md:grid-cols-4 lg:grid-cols-6">
        {/* Brand */}
        <div className="col-span-2 md:col-span-4 lg:col-span-2">
          <Link href="/" className="inline-flex items-center gap-2.5 text-white">
            <span className="flex size-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-300 to-brand-500 text-brand-900"><Pill className="size-5" /></span>
            <span className="text-lg font-bold tracking-tight">{env.appName}</span>
          </Link>
          <p className="mt-4 max-w-sm leading-relaxed">A regulated B2B marketplace connecting licensed pharmacies, hospitals and distributors with verified pharmaceutical companies across Nepal.</p>
          <ul className="mt-5 space-y-2.5">
            {env.supportPhone && <li><a href={`tel:${env.supportPhone}`} className={`inline-flex items-center gap-2 ${linkCls}`}><Phone className="size-4 text-brand-300" /> {env.supportPhone}</a></li>}
            {env.supportEmail && <li><a href={`mailto:${env.supportEmail}`} className={`inline-flex items-center gap-2 break-all ${linkCls}`}><Mail className="size-4 shrink-0 text-brand-300" /> {env.supportEmail}</a></li>}
            <li className="flex items-center gap-2 text-sidebar-foreground/75"><MapPin className="size-4 text-brand-300" /> Kathmandu, Nepal</li>
          </ul>
        </div>

        {COLUMNS.map((col) => (
          <nav key={col.title} aria-label={col.title}>
            <p className="mb-4 text-xs font-semibold uppercase tracking-wider text-white">{col.title}</p>
            <ul className="space-y-2.5">
              {col.links.filter((l): l is FooterLink => !!l).map((l) => (
                <li key={l.href + l.label}>
                  {l.external ? <a href={l.href} className={linkCls}>{l.label}</a> : <Link href={l.href} className={linkCls}>{l.label}</Link>}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>

      {/* CTA band */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-4 rounded-2xl bg-gradient-to-r from-primary to-brand-500 p-5 text-white sm:flex-row sm:items-center sm:p-6">
          <div className="flex items-start gap-3">
            <span className="hidden size-11 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25 sm:flex"><Building2 className="size-5" /></span>
            <div>
              <p className="text-base font-semibold">Are you a pharmaceutical manufacturer or distributor?</p>
              <p className="text-sm text-white/85">List your products and reach licensed buyers nationwide.</p>
            </div>
          </div>
          {env.companyPortalUrl ? (
            <a href={`${env.companyPortalUrl}/register`} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-primary shadow-sm transition-colors hover:bg-brand-50">Start selling <ArrowRight className="size-4" /></a>
          ) : (
            <Link href="/support" className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-primary">Contact us <ArrowRight className="size-4" /></Link>
          )}
        </div>
      </div>

      <div className="mt-10 border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-5 text-xs text-sidebar-foreground/60 sm:px-6 md:flex-row md:items-center md:justify-between">
          <p>© {year} {env.appName}. For licensed business buyers only.</p>
          <p className="inline-flex items-start gap-1.5 md:max-w-xl md:text-right"><BadgeCheck className="mt-px size-3.5 shrink-0 text-brand-300" /> Prescription, controlled and narcotic products are sold strictly according to each buyer&apos;s license eligibility.</p>
        </div>
      </div>
    </footer>
  )
}
