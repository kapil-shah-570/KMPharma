"use client"

import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Info } from "lucide-react"
import { api } from "@/lib/api/client"
import { env } from "@/lib/env"

/**
 * "Continue with Google". Always visible; the OAuth flow itself runs entirely on the server.
 * If the API has no Google credentials yet, clicking explains that instead of navigating.
 */
export function GoogleButton({ next, label = "Continue with Google" }: { next?: string; label?: string }) {
  const providers = useQuery({ queryKey: ["auth-providers"], queryFn: () => api.get<{ google: boolean }>("/auth/providers"), staleTime: 10 * 60_000, retry: false })
  const [notice, setNotice] = useState(false)
  const href = `${env.apiUrl}/auth/google/start?portal=seller${next ? `&next=${encodeURIComponent(next)}` : ""}`
  return (
    <div className="space-y-2">
      <a
        href={href}
        onClick={(e) => { if (providers.data && !providers.data.google) { e.preventDefault(); setNotice(true) } }}
        className="flex h-11 w-full items-center justify-center gap-3 rounded-xl border border-input bg-card text-sm font-semibold text-foreground shadow-xs transition-[background-color,border-color,box-shadow] hover:border-highlight/50 hover:bg-brand-50 hover:shadow-[var(--shadow-card)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:hover:bg-accent/40"
      >
        <svg aria-hidden viewBox="0 0 48 48" className="size-5">
          <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
          <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
          <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
          <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
        </svg>
        {label}
      </a>
      {notice && (
        <p role="status" className="flex items-start gap-2 rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-900 ring-1 ring-brand-100 dark:bg-accent dark:text-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" /> Google sign-in isn&apos;t configured on this server yet. Use your email code or password below.
        </p>
      )}
    </div>
  )
}

export function OrDivider({ label = "or" }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
      <span className="h-px flex-1 bg-border" />{label}<span className="h-px flex-1 bg-border" />
    </div>
  )
}

const GOOGLE_ERRORS: Record<string, string> = {
  google_disabled: "Google sign-in isn't configured yet. Use your email code or password.",
  google_cancelled: "Google sign-in was cancelled.",
  google_failed: "We couldn't verify your Google account. Please try again.",
  google_state: "Your sign-in session expired. Please try again.",
  google_mismatch: "This email is already linked to a different Google account.",
  account_disabled: "This account is disabled. Contact your administrator.",
  invite_pending: "Accept your invitation email first, then sign in.",
  too_many_attempts: "Too many verification attempts. Try again later.",
}
export const googleErrorMessage = (code: string | null) => (code ? GOOGLE_ERRORS[code] ?? null : null)
