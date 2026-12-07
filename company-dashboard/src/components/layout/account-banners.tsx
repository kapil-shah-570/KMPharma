"use client"

import Link from "next/link"
import { AlertTriangle, MailWarning } from "lucide-react"
import { useAuthStore } from "@/stores/auth-store"
import { differenceInDays, parseISO } from "date-fns"

/** Non-blocking warnings: unverified email, expiring/expired licenses. */
export function AccountBanners() {
  const user = useAuthStore((s) => s.user)
  const org = useAuthStore((s) => s.organization)
  if (!user || !org) return null

  const expiring = org.licenses.filter((l) => l.expiresAt && differenceInDays(parseISO(l.expiresAt), new Date()) <= 30)
  const banners: { key: string; tone: "warning" | "danger"; icon: typeof AlertTriangle; text: string; href: string; cta: string }[] = []

  if (org.status === "expired")
    banners.push({ key: "expired", tone: "danger", icon: AlertTriangle, text: "Your license has expired. Listings are hidden from buyers until a valid license is verified.", href: "/settings/licenses", cta: "Renew license" })
  else if (expiring.length)
    banners.push({ key: "expiring", tone: "warning", icon: AlertTriangle, text: `${expiring.length} license document(s) expire within 30 days.`, href: "/settings/licenses", cta: "Review licenses" })
  if (!user.emailVerified)
    banners.push({ key: "email", tone: "warning", icon: MailWarning, text: "Please verify your email address.", href: "/verify-email", cta: "Verify now" })

  if (!banners.length) return null
  return (
    <div className="space-y-px">
      {banners.map((b) => (
        <div key={b.key} role="status" className={b.tone === "danger" ? "bg-red-600 text-white" : "bg-amber-50 text-amber-900"}>
          <div className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm lg:px-6">
            <b.icon className="size-4 shrink-0" />
            <span>{b.text}</span>
            <Link href={b.href} className="font-semibold underline underline-offset-2">{b.cta}</Link>
          </div>
        </div>
      ))}
    </div>
  )
}
