"use client"

import { Suspense, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useQueryClient } from "@tanstack/react-query"
import {
  ArrowRight, BadgePercent, Bell, Building2, ChevronDown, ClipboardList, FileText, HeartPulse, HelpCircle, LayoutDashboard,
  LayoutGrid, LifeBuoy, LogIn, LogOut, Mail, Menu, Package, Phone, Pill, RefreshCcw, Shield, ShieldCheck, ShoppingCart,
  Sparkles, Store, Syringe, Thermometer, Truck, User, UserPlus, type LucideIcon,
} from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { StatusBadge } from "@/components/common/status-badge"
import { NotificationPanel } from "@/components/layout/notification-panel"
import { authApi } from "@/features/auth/api"
import { useCartUI } from "@/features/cart/store"
import { useCategories } from "@/features/marketplace/api"
import { env } from "@/lib/env"
import { initials } from "@/lib/format"
import { disconnectSocket } from "@/lib/socket"
import { cn } from "@/lib/utils"
import { useAuthStore } from "@/stores/auth-store"
import type { Category } from "@/types/domain"
import { useCartCount } from "./cart-drawer"
import { SearchBar } from "./search-bar"

/** `wide`: only shown in the desktop nav row from xl up (it stays in the drawer and the utility strip). */
type NavItem = { href: string; label: string; icon: LucideIcon; badge?: string; wide?: boolean }
const NAV: NavItem[] = [
  { href: "/search", label: "All products", icon: Package },
  { href: "/suppliers", label: "Suppliers", icon: Store },
  { href: "/search?offers=true", label: "Wholesale offers", icon: BadgePercent, badge: "Deals" },
  { href: "/account/rfqs/new", label: "Request quotation", icon: ClipboardList },
  { href: "/how-it-works", label: "How it works", icon: Sparkles, wide: true },
]

/** Picks a fitting icon for a category from its slug/name (categories come from the API without icon assets). */
function categoryIcon(c: Pick<Category, "slug" | "name">): LucideIcon {
  const s = `${c.slug} ${c.name}`.toLowerCase()
  if (/inject|vaccine|syringe|biolog/.test(s)) return Syringe
  if (/cold|insulin|refriger/.test(s)) return Thermometer
  if (/cardio|heart|diabet|chronic/.test(s)) return HeartPulse
  if (/device|surgical|equipment|consum/.test(s)) return Shield
  if (/otc|vitamin|supplement|nutri|wellness/.test(s)) return Sparkles
  return Pill
}

/** Publishes the sticky header height as --site-header-h so sticky sidebars can sit right below it. */
function useHeaderHeight(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const set = () => document.documentElement.style.setProperty("--site-header-h", `${el.offsetHeight}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
}

function useLogout() {
  const clear = useAuthStore((s) => s.clear)
  const qc = useQueryClient()
  const router = useRouter()
  return async () => {
    try { await authApi.logout() } finally { disconnectSocket(); clear(); qc.clear(); router.replace("/") }
  }
}

/* ------------------------------------------------------------------ Logo */
function Logo() {
  return (
    <Link href="/" className="group flex shrink-0 items-center gap-2.5" aria-label={`${env.appName} home`}>
      <span className="flex size-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-300 via-brand-500 to-primary text-white shadow-[0_6px_16px_-6px_rgb(26_163_217/0.7)] ring-1 ring-white/40 transition-transform group-hover:scale-[1.03]">
        <Pill className="size-5" />
      </span>
      <span className="hidden leading-tight sm:block">
        <span className="block text-[1.05rem] font-bold tracking-tight text-foreground">{env.appName}</span>
        <span className="block text-[11px] font-medium text-muted-foreground">Verified B2B pharma wholesale</span>
      </span>
    </Link>
  )
}

/* ------------------------------------------------------------------ Categories mega menu */
function CategoriesMenu() {
  const cats = useCategories()
  const top = cats.data?.filter((c) => !c.parentId) ?? []
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="group inline-flex h-10 items-center gap-2 rounded-lg bg-white/12 px-3.5 text-sm font-semibold text-white ring-1 ring-white/15 transition-colors hover:bg-white/20 data-[state=open]:bg-white data-[state=open]:text-primary">
          <LayoutGrid className="size-4" /> All categories <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={8} className="w-[min(720px,calc(100vw-2rem))] p-0">
        <div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
          <div>
            <p className="text-sm font-semibold text-foreground">Browse by category</p>
            <p className="text-xs text-muted-foreground">Licensed products from verified manufacturers and distributors</p>
          </div>
          <Link href="/search" className="hidden items-center gap-1 text-xs font-semibold text-primary hover:underline sm:inline-flex">View all <ArrowRight className="size-3.5" /></Link>
        </div>
        <div className="grid max-h-[60vh] grid-cols-1 gap-0.5 overflow-y-auto p-2 sm:grid-cols-2 lg:grid-cols-3">
          {top.map((c) => {
            const Icon = categoryIcon(c)
            return (
              <DropdownMenuItem key={c.id} asChild className="gap-3 p-2">
                <Link href={`/search?category=${c.slug}`}>
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 ring-1 ring-brand-100 dark:bg-accent dark:ring-border"><Icon className="size-4 text-highlight" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{c.name}</span>
                    {c.productCount !== undefined && <span className="block text-xs font-normal text-muted-foreground">{c.productCount.toLocaleString()} {c.productCount === 1 ? "product" : "products"}</span>}
                  </span>
                </Link>
              </DropdownMenuItem>
            )
          })}
          {cats.isPending && Array.from({ length: 6 }).map((_, i) => <div key={i} className="m-1 h-12 animate-pulse rounded-lg bg-muted" />)}
          {!cats.isPending && !top.length && <p className="col-span-full p-4 text-center text-sm text-muted-foreground">No categories yet.</p>}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-b-xl border-t border-border/70 bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-3.5 text-highlight" /> License-checked sellers</span>
          <span className="inline-flex items-center gap-1.5"><Thermometer className="size-3.5 text-highlight" /> Cold-chain items flagged</span>
          <span className="inline-flex items-center gap-1.5"><Truck className="size-3.5 text-highlight" /> Tracked delivery</span>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/* ------------------------------------------------------------------ Simple nav dropdowns */
function MenuRow({ href, icon: Icon, title, desc, external }: { href: string; icon: LucideIcon; title: string; desc?: string; external?: boolean }) {
  const inner = (
    <>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted"><Icon className="size-4 text-highlight" /></span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-foreground">{title}</span>
        {desc && <span className="block truncate text-xs font-normal text-muted-foreground">{desc}</span>}
      </span>
    </>
  )
  return (
    <DropdownMenuItem asChild className="gap-3 p-2">
      {external ? <a href={href}>{inner}</a> : <Link href={href}>{inner}</Link>}
    </DropdownMenuItem>
  )
}

function NavDropdown({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="group inline-flex h-9 items-center gap-1 rounded-lg px-3 text-sm font-medium text-white/90 transition-colors hover:bg-white/12 hover:text-white data-[state=open]:bg-white/15 data-[state=open]:text-white">
          {label} <ChevronDown className="size-3.5 opacity-80 transition-transform group-data-[state=open]:rotate-180" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-72">{children}</DropdownMenuContent>
    </DropdownMenu>
  )
}

const menuHeading = "text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"

function HelpMenu() {
  return (
    <NavDropdown label="Help">
      <DropdownMenuLabel className={menuHeading}>Help & support</DropdownMenuLabel>
      <MenuRow href="/support" icon={LifeBuoy} title="Help center" desc="Ordering, payments, delivery, returns" />
      <MenuRow href="/how-it-works" icon={HelpCircle} title="How the marketplace works" desc="Verification, pricing and checkout" />
      <MenuRow href="/account/support" icon={FileText} title="My support tickets" desc="Track open requests" />
      {(env.supportPhone || env.supportEmail) && <DropdownMenuSeparator />}
      {env.supportPhone && <MenuRow href={`tel:${env.supportPhone}`} icon={Phone} title={env.supportPhone} desc="Call the buyer desk" external />}
      {env.supportEmail && <MenuRow href={`mailto:${env.supportEmail}`} icon={Mail} title={env.supportEmail} desc="Reply within one business day" external />}
    </NavDropdown>
  )
}

function SellMenu() {
  if (!env.companyPortalUrl) return null
  return (
    <NavDropdown label="For suppliers">
      <DropdownMenuLabel className={menuHeading}>Sell on {env.appName}</DropdownMenuLabel>
      <MenuRow href={`${env.companyPortalUrl}/register`} icon={Building2} title="Register your company" desc="Manufacturers and authorized distributors" external />
      <MenuRow href={`${env.companyPortalUrl}/login`} icon={LogIn} title="Seller sign in" desc="Open the company dashboard" external />
      <MenuRow href="/suppliers" icon={Store} title="Supplier directory" desc="Browse verified companies" />
    </NavDropdown>
  )
}

/* ------------------------------------------------------------------ Nav row links (active state) */
function NavLinks() {
  const pathname = usePathname()
  const sp = useSearchParams()
  const isActive = (href: string) => {
    const [path, query] = href.split("?")
    if (query) return pathname === path && [...new URLSearchParams(query)].every(([k, v]) => sp.get(k) === v)
    if (path === "/search") return pathname === "/search" && !sp.get("offers")
    return pathname === path || pathname.startsWith(`${path}/`)
  }
  return (
    <>
      {NAV.map((n) => {
        const active = isActive(n.href)
        return (
          <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
            className={cn(n.wide && "!hidden xl:!inline-flex", "relative inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-white/90 transition-colors hover:bg-white/12 hover:text-white", active && "bg-white/15 text-white after:absolute after:inset-x-3 after:-bottom-[7px] after:h-0.5 after:rounded-full after:bg-brand-300")}>
            {n.label}
            {n.badge && <span className="rounded-full bg-amber-400 px-1.5 py-px text-[10px] font-bold uppercase leading-4 tracking-wide text-amber-950">{n.badge}</span>}
          </Link>
        )
      })}
    </>
  )
}

/* ------------------------------------------------------------------ Actions */
function CartButton() {
  const n = useCartCount()
  const setOpen = useCartUI((s) => s.setOpen)
  return (
    <Button variant="ghost" className="relative h-10 gap-2 px-2.5" onClick={() => setOpen(true)} aria-label={`Cart${n ? `, ${n} items` : ""}`}>
      <span className="relative">
        <ShoppingCart className="size-5" />
        {n > 0 && <span className="absolute -right-2 -top-2 flex min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-[18px] text-primary-foreground ring-2 ring-background">{n > 99 ? "99+" : n}</span>}
      </span>
      <span className="hidden text-sm font-medium xl:inline">Cart</span>
    </Button>
  )
}

function AccountMenu() {
  const { user, organization } = useAuthStore()
  const logout = useLogout()
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="group flex h-10 items-center gap-2 rounded-xl px-1.5 transition-colors hover:bg-muted data-[state=open]:bg-muted" aria-label="Account menu">
          <Avatar className="size-8 ring-2 ring-brand-100 dark:ring-border">
            {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" />}
            <AvatarFallback className="bg-primary text-xs font-semibold text-primary-foreground">{initials(user?.name)}</AvatarFallback>
          </Avatar>
          <span className="hidden max-w-40 text-left leading-tight lg:block">
            <span className="block truncate text-[11px] text-muted-foreground">Hello, {user?.name?.split(" ")[0]}</span>
            <span className="block truncate text-sm font-semibold text-foreground">My account</span>
          </span>
          <ChevronDown className="hidden size-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-180 lg:block" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-[min(300px,calc(100vw-1.5rem))] p-0">
        <div className="brand-gradient rounded-t-xl px-4 py-3.5 text-white">
          <div className="flex items-center gap-3">
            <Avatar className="size-10 ring-2 ring-white/40">
              {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" />}
              <AvatarFallback className="bg-white/20 text-sm font-semibold text-white">{initials(user?.name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{user?.name}</p>
              <p className="truncate text-xs text-white/80">{user?.email}</p>
            </div>
          </div>
          {organization && (
            <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-white/12 px-2.5 py-1.5 ring-1 ring-white/15">
              <span className="flex min-w-0 items-center gap-1.5 text-xs"><Building2 className="size-3.5 shrink-0" /><span className="truncate">{organization.legalName}</span></span>
              <StatusBadge status={organization.status} />
            </div>
          )}
        </div>
        <div className="p-1.5">
          <DropdownMenuGroup>
            <DropdownMenuLabel className={cn(menuHeading, "pb-1")}>Buying</DropdownMenuLabel>
            <DropdownMenuItem asChild><Link href="/account"><LayoutDashboard /> Dashboard</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link href="/account/orders"><Package /> Orders</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link href="/account/purchase-orders"><FileText /> Purchase orders</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link href="/account/rfqs"><ClipboardList /> Quotations (RFQs)</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link href="/account/reorder"><RefreshCcw /> Quick reorder</Link></DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel className={cn(menuHeading, "pb-1")}>Account</DropdownMenuLabel>
            <DropdownMenuItem asChild><Link href="/account/organization"><Building2 /> Organization & licenses</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link href="/account/settings/profile"><User /> Profile</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link href="/account/settings/security"><Shield /> Security</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link href="/account/settings/notifications"><Bell /> Notification settings</Link></DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={logout}><LogOut /> Sign out</DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/* ------------------------------------------------------------------ Mobile drawer */
function MobileDrawer({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { status, user, organization } = useAuthStore()
  const cats = useCategories()
  const logout = useLogout()
  const close = () => onOpenChange(false)
  const authed = status === "authenticated"
  const row = "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
  const heading = "px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex w-[min(320px,88vw)] flex-col gap-0 p-0">
        <SheetTitle className="sr-only">Menu</SheetTitle>
        <div className="brand-gradient px-4 pb-4 pt-5 text-white">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25"><Pill className="size-4" /></span>
            <span className="font-semibold">{env.appName}</span>
          </div>
          {authed ? (
            <div className="mt-4 flex items-center gap-3 rounded-xl bg-white/12 p-2.5 ring-1 ring-white/15">
              <Avatar className="size-9"><AvatarFallback className="bg-white/20 text-xs font-semibold text-white">{initials(user?.name)}</AvatarFallback></Avatar>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{user?.name}</p>
                <p className="truncate text-xs text-white/80">{organization?.legalName}</p>
              </div>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button asChild size="sm" variant="secondary" className="bg-white text-primary hover:bg-white/90"><Link href="/login" onClick={close}><LogIn /> Sign in</Link></Button>
              <Button asChild size="sm" className="bg-white/15 text-white ring-1 ring-white/30 hover:bg-white/25"><Link href="/register" onClick={close}><UserPlus /> Register</Link></Button>
            </div>
          )}
        </div>
        <nav className="flex-1 overflow-y-auto px-2 pb-6" aria-label="Mobile">
          <p className={heading}>Shop</p>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} onClick={close} className={row}>
              <n.icon className="size-4 text-highlight" /> <span className="flex-1">{n.label}</span>
              {n.badge && <span className="rounded-full bg-amber-400 px-1.5 text-[10px] font-bold uppercase text-amber-950">{n.badge}</span>}
            </Link>
          ))}
          {!!cats.data?.length && (
            <>
              <p className={heading}>Categories</p>
              {cats.data.filter((c) => !c.parentId).slice(0, 8).map((c) => {
                const Icon = categoryIcon(c)
                return <Link key={c.id} href={`/search?category=${c.slug}`} onClick={close} className={row}><Icon className="size-4 text-muted-foreground" /> <span className="flex-1 truncate">{c.name}</span>{c.productCount !== undefined && <span className="text-xs text-muted-foreground">{c.productCount}</span>}</Link>
              })}
              <Link href="/search" onClick={close} className={cn(row, "text-primary")}><LayoutGrid className="size-4" /> View all categories</Link>
            </>
          )}
          {authed && (
            <>
              <p className={heading}>My account</p>
              <Link href="/account" onClick={close} className={row}><LayoutDashboard className="size-4 text-muted-foreground" /> Dashboard</Link>
              <Link href="/account/orders" onClick={close} className={row}><Package className="size-4 text-muted-foreground" /> Orders</Link>
              <Link href="/account/rfqs" onClick={close} className={row}><ClipboardList className="size-4 text-muted-foreground" /> Quotations (RFQs)</Link>
              <Link href="/account/settings/profile" onClick={close} className={row}><User className="size-4 text-muted-foreground" /> Profile & settings</Link>
            </>
          )}
          <p className={heading}>Help</p>
          <Link href="/support" onClick={close} className={row}><LifeBuoy className="size-4 text-muted-foreground" /> Help center</Link>
          {env.supportPhone && <a href={`tel:${env.supportPhone}`} className={row}><Phone className="size-4 text-muted-foreground" /> {env.supportPhone}</a>}
          {env.companyPortalUrl && <a href={`${env.companyPortalUrl}/register`} className={row}><Building2 className="size-4 text-muted-foreground" /> Sell on {env.appName}</a>}
          {authed && <button type="button" onClick={() => { close(); void logout() }} className={cn(row, "mt-2 w-full text-destructive hover:bg-destructive/10")}><LogOut className="size-4" /> Sign out</button>}
        </nav>
      </SheetContent>
    </Sheet>
  )
}

/* ------------------------------------------------------------------ Header */
export function MarketplaceHeader() {
  const status = useAuthStore((s) => s.status)
  const [mobile, setMobile] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const ref = useRef<HTMLElement>(null)
  const authed = status === "authenticated"
  useHeaderHeight(ref)

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 4)
    on()
    window.addEventListener("scroll", on, { passive: true })
    return () => window.removeEventListener("scroll", on)
  }, [])

  return (
    <>
      {/* Utility strip scrolls away; only the main bar stays pinned. */}
      <div className="hidden bg-brand-900 text-xs text-brand-100 md:block dark:bg-sidebar">
        <div className="mx-auto flex h-9 max-w-7xl items-center justify-between gap-4 px-6">
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate"><ShieldCheck className="size-3.5 shrink-0 text-brand-300" /> Verified B2B pharmaceutical marketplace · licensed buyers and sellers only</span>
          <div className="flex shrink-0 items-center gap-5">
            <Link href="/how-it-works" className="hidden transition-colors hover:text-white lg:inline">How it works</Link>
            <Link href="/support" className="transition-colors hover:text-white">Help center</Link>
            {env.supportPhone && <a href={`tel:${env.supportPhone}`} className="hidden items-center gap-1 transition-colors hover:text-white lg:inline-flex"><Phone className="size-3" /> {env.supportPhone}</a>}
            {env.companyPortalUrl && <a href={`${env.companyPortalUrl}/register`} className="inline-flex items-center gap-1 font-semibold text-brand-300 transition-colors hover:text-white"><Building2 className="size-3" /> Sell on {env.appName}</a>}
          </div>
        </div>
      </div>

      <header ref={ref} className={cn("sticky top-0 z-40 border-b border-border/70 bg-background/95 backdrop-blur-md transition-shadow supports-[backdrop-filter]:bg-background/85", scrolled && "shadow-[var(--shadow-raised)]")}>
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-3 sm:gap-4 sm:px-6 lg:h-[72px]">
          <Button variant="ghost" size="icon" className="-ml-1 lg:hidden" aria-label="Open menu" onClick={() => setMobile(true)}><Menu className="size-5" /></Button>
          <Logo />
          <Suspense fallback={<div className="hidden h-10 flex-1 md:block" />}><SearchBar className="mx-auto hidden max-w-2xl flex-1 md:block" /></Suspense>
          <div className="ml-auto flex items-center gap-0.5 sm:gap-1 md:ml-0">
            {authed ? (
              <>
                <Button asChild variant="ghost" className="hidden h-10 gap-2 px-2.5 xl:inline-flex"><Link href="/account/rfqs/new"><ClipboardList className="size-5" /><span className="text-sm font-medium">Get a quote</span></Link></Button>
                <NotificationPanel />
                <CartButton />
                <AccountMenu />
              </>
            ) : status === "unauthenticated" ? (
              <>
                <CartButton />
                <Button asChild variant="ghost" className="h-10 px-2.5 sm:px-3"><Link href="/login" aria-label="Sign in"><User className="size-5 sm:hidden" /><span className="hidden sm:inline">Sign in</span></Link></Button>
                <Button asChild className="hidden h-10 px-4 sm:inline-flex"><Link href="/register">Register as buyer</Link></Button>
              </>
            ) : (
              <div className="h-10 w-24 animate-pulse rounded-lg bg-muted" aria-hidden />
            )}
          </div>
        </div>
        <div className="px-3 pb-3 sm:px-6 md:hidden"><Suspense fallback={<div className="h-10" />}><SearchBar /></Suspense></div>
        <nav aria-label="Marketplace" className="hidden bg-primary lg:block">
          <div className="mx-auto flex h-12 max-w-7xl items-center gap-1 px-6">
            <CategoriesMenu />
            <span className="mx-2 h-5 w-px bg-white/20" aria-hidden />
            <Suspense><NavLinks /></Suspense>
            <div className="ml-auto flex items-center gap-1">
              <HelpMenu />
              <SellMenu />
            </div>
          </div>
        </nav>
      </header>
      <MobileDrawer open={mobile} onOpenChange={setMobile} />
    </>
  )
}
