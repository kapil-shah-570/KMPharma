"use client"

import Link from "next/link"
import { AlertTriangle, MailWarning } from "lucide-react"
import { differenceInDays, parseISO } from "date-fns"
import { useAuthStore } from "@/stores/auth-store"

export function AccountBanners() {
  const user = useAuthStore((s) => s.user)
  const org = useAuthStore((s) => s.organization)
  if (!user || !org) return null
  const expiring = org.licenses.filter((l) => l.expiresAt && differenceInDays(parseISO(l.expiresAt), new Date()) <= 30)
  const items: { key: string; danger?: boolean; icon: typeof AlertTriangle; text: string; href: string; cta: string }[] = []
  if (org.status === "expired") items.push({ key: "exp", danger: true, icon: AlertTriangle, text: "Your license has expired. Purchasing of regulated products is blocked until a renewed license is verified.", href: "/account/organization", cta: "Upload renewal" })
  else if (expiring.length) items.push({ key: "soon", icon: AlertTriangle, text: `${expiring.length} license(s) expire within 30 days.`, href: "/account/organization", cta: "Review licenses" })
  if (!user.emailVerified) items.push({ key: "email", icon: MailWarning, text: "Please verify your email address.", href: "/verify-email", cta: "Verify" })
  if (!items.length) return null
  return (
    <div>
      {items.map((b) => (
        <div key={b.key} role="status" className={b.danger ? "bg-red-600 text-white" : "bg-amber-50 text-amber-900"}>
          <div className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm lg:px-6"><b.icon className="size-4" /> {b.text} <Link href={b.href} className="font-semibold underline">{b.cta}</Link></div>
        </div>
      ))}
    </div>
  )
}
