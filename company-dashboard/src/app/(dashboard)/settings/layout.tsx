"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { PageHeader } from "@/components/common/page-header"
import { useCan } from "@/stores/auth-store"
import { PERMISSIONS } from "@/lib/permissions"
import { cn } from "@/lib/utils"

const ITEMS = [
  { href: "/settings/account", label: "My account" },
  { href: "/settings/security", label: "Security" },
  { href: "/settings/notifications", label: "Notifications" },
  { href: "/settings/profile", label: "Company profile", permission: PERMISSIONS.settingsManage },
  { href: "/settings/branches", label: "Branches", permission: PERMISSIONS.settingsManage },
  { href: "/settings/licenses", label: "Business licenses", permission: PERMISSIONS.settingsManage },
  { href: "/settings/warehouses", label: "Warehouses", permission: PERMISSIONS.settingsManage },
  { href: "/settings/payment", label: "Payment information", permission: PERMISSIONS.settingsManage },
  { href: "/employees", label: "Employee permissions", permission: PERMISSIONS.employeesManage },
  { href: "/settings/integrations", label: "API & integrations", permission: PERMISSIONS.settingsManage },
]

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const can = useCan()
  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Settings">
          <ul className="flex gap-1 overflow-x-auto pb-1 lg:flex-col">
            {ITEMS.filter((i) => can(i.permission)).map((i) => (
              <li key={i.href}>
                <Link href={i.href} aria-current={pathname === i.href ? "page" : undefined} className={cn("block whitespace-nowrap rounded-md px-3 py-2 text-sm hover:bg-muted", pathname === i.href && "bg-accent font-medium text-accent-foreground")}>
                  {i.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 space-y-6">{children}</div>
      </div>
    </>
  )
}
