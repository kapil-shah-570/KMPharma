"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { ChevronDown, ChevronsLeft, Pill } from "lucide-react"
import { useState } from "react"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useCan, useAuthStore } from "@/stores/auth-store"
import { useUIStore } from "@/stores/ui-store"
import { env } from "@/lib/env"
import { cn } from "@/lib/utils"
import { NAV, type NavItem } from "./nav-config"

function isActive(pathname: string, href: string) {
  if (href === "/account") return pathname === "/account"
  return pathname === href || pathname.startsWith(`${href}/`)
}

function NavLink({ item, collapsed, onNavigate }: { item: NavItem; collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname()
  const can = useCan()
  const active = isActive(pathname, item.href)
  const children = item.children?.filter((c) => can(c.permission))
  const [open, setOpen] = useState(active)
  const Icon = item.icon

  const base = cn(
    "relative flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150",
    "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
    active && "bg-sidebar-accent text-sidebar-accent-foreground shadow-[inset_0_0_0_1px_rgb(122_217_255/0.12)] before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-sidebar-primary",
    collapsed && "justify-center px-2",
  )

  if (collapsed || !children?.length) {
    const link = (
      <Link href={item.href} className={base} onClick={onNavigate} aria-current={active ? "page" : undefined}>
        <Icon className={cn("size-4 shrink-0", active && "text-sidebar-primary")} />
        {!collapsed && <span className="truncate">{item.title}</span>}
      </Link>
    )
    return collapsed ? (
      <Tooltip>
        <TooltipTrigger asChild>{link}</TooltipTrigger>
        <TooltipContent side="right">{item.title}</TooltipContent>
      </Tooltip>
    ) : (
      link
    )
  }

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className={base}>
        <Icon className={cn("size-4 shrink-0", active && "text-sidebar-primary")} />
        <span className="flex-1 truncate text-left">{item.title}</span>
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="ml-5 mt-1 space-y-0.5 border-l border-sidebar-border pl-3">
          {children.map((c) => {
            const childActive = pathname === c.href
            return (
              <li key={c.href}>
                <Link
                  href={c.href}
                  onClick={onNavigate}
                  aria-current={childActive ? "page" : undefined}
                  className={cn(
                    "block rounded-md px-2 py-1.5 text-sm text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                    childActive && "bg-sidebar-accent/60 font-medium text-sidebar-primary",
                  )}
                >
                  {c.title}
                </Link>
              </li>
            )
          })}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

function SidebarBody({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const can = useCan()
  const org = useAuthStore((s) => s.organization)
  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className={cn("flex h-16 shrink-0 items-center gap-2 border-b border-sidebar-border px-4", collapsed && "justify-center px-2")}>
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-300 to-brand-500 text-brand-900 shadow-[0_4px_14px_-4px_rgb(26_163_217/0.6)]">
          <Pill className="size-4" />
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{org?.legalName ?? env.appName}</p>
            <p className="truncate text-xs text-sidebar-foreground/60">Buyer account</p>
          </div>
        )}
      </div>
      <ScrollArea className="flex-1">
        <nav className="space-y-5 p-3" aria-label="Main">
          {NAV.map((section) => {
            const items = section.items.filter((i) => can(i.permission))
            if (!items.length) return null
            return (
              <div key={section.label}>
                {!collapsed && <p className="mb-1 px-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-sidebar-foreground/45">{section.label}</p>}
                <ul className="space-y-0.5">
                  {items.map((item) => (
                    <li key={item.href}><NavLink item={item} collapsed={collapsed} onNavigate={onNavigate} /></li>
                  ))}
                </ul>
              </div>
            )
          })}
        </nav>
      </ScrollArea>
    </div>
  )
}

export function Sidebar() {
  const { sidebarCollapsed, toggleSidebar, mobileNavOpen, setMobileNav } = useUIStore()
  return (
    <>
      <aside className={cn("relative hidden shrink-0 border-r bg-sidebar transition-[width] duration-200 lg:block", sidebarCollapsed ? "w-16" : "w-64")}>
        <div className="sticky top-[var(--site-header-h,0px)] h-[calc(100vh-var(--site-header-h,0px))]">
          <SidebarBody collapsed={sidebarCollapsed} />
        </div>
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="absolute -right-3 top-20 z-10 flex size-6 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-[var(--shadow-raised)] transition-colors hover:border-highlight hover:text-highlight"
        >
          <ChevronsLeft className={cn("size-3.5 transition-transform", sidebarCollapsed && "rotate-180")} />
        </button>
      </aside>
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNav}>
        <SheetContent side="left" className="w-72 border-0 p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SidebarBody collapsed={false} onNavigate={() => setMobileNav(false)} />
        </SheetContent>
      </Sheet>
    </>
  )
}
