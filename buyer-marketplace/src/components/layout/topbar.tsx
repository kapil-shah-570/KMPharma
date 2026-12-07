"use client"

import { PanelLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useAuthStore } from "@/stores/auth-store"
import { useUIStore } from "@/stores/ui-store"
import { Breadcrumbs } from "./breadcrumbs"

/** Slim account bar under the site header: breadcrumbs, plus the account-menu toggle on small screens. */
export function Topbar() {
  const setMobileNav = useUIStore((s) => s.setMobileNav)
  const org = useAuthStore((s) => s.organization)
  return (
    <div className="flex h-12 items-center gap-3 border-b border-border/70 bg-card/70 px-4 backdrop-blur-sm lg:px-8">
      <Button variant="outline" size="sm" className="lg:hidden" onClick={() => setMobileNav(true)} aria-label="Open account menu">
        <PanelLeft /> Account menu
      </Button>
      <Breadcrumbs />
      {org && <span className="ml-auto hidden truncate text-xs text-muted-foreground sm:block lg:hidden">{org.legalName}</span>}
    </div>
  )
}
