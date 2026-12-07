"use client"

import { Menu } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useUIStore } from "@/stores/ui-store"
import { Breadcrumbs } from "./breadcrumbs"
import { GlobalSearch } from "./global-search"
import { NotificationPanel } from "./notification-panel"
import { UserMenu } from "./user-menu"

export function Topbar() {
  const setMobileNav = useUIStore((s) => s.setMobileNav)
  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border/70 bg-card/85 px-4 shadow-[0_1px_0_rgb(18_59_74/0.02)] backdrop-blur-md supports-[backdrop-filter]:bg-card/70 lg:px-6">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileNav(true)} aria-label="Open navigation">
        <Menu />
      </Button>
      <Breadcrumbs />
      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        <GlobalSearch />
        <NotificationPanel />
        <UserMenu />
      </div>
    </header>
  )
}
