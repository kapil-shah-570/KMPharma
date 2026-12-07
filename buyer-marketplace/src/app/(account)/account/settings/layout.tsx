"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { PageHeader } from "@/components/common/page-header"
import { cn } from "@/lib/utils"

const ITEMS = [
  { href: "/account/settings/profile", label: "My profile" },
  { href: "/account/settings/security", label: "Security" },
  { href: "/account/settings/notifications", label: "Notifications" },
]

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[200px_1fr]">
        <nav aria-label="Settings"><ul className="flex gap-1 overflow-x-auto lg:flex-col">{ITEMS.map((i) => <li key={i.href}><Link href={i.href} aria-current={pathname === i.href ? "page" : undefined} className={cn("block whitespace-nowrap rounded-md px-3 py-2 text-sm hover:bg-muted", pathname === i.href && "bg-accent font-medium")}>{i.label}</Link></li>)}</ul></nav>
        <div className="min-w-0 space-y-6">{children}</div>
      </div>
    </>
  )
}
