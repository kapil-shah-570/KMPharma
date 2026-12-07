"use client"

import { useCan } from "@/stores/auth-store"

/** Hides children unless the current user has the permission. Backend still enforces. */
export function Can({ permission, children, fallback = null }: { permission?: string; children: React.ReactNode; fallback?: React.ReactNode }) {
  const can = useCan()
  return <>{can(permission) ? children : fallback}</>
}
