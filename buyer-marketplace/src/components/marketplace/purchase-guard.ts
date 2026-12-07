"use client"

import { useAuthStore, useCan } from "@/stores/auth-store"
import { PERMISSIONS } from "@/lib/permissions"
import type { MarketplaceProduct } from "@/types/domain"

export type GuardState =
  | { ok: true }
  | { ok: false; reason: "login" | "pending" | "suspended" | "permission" | "restricted" | "unavailable" | "loading"; message: string }

/**
 * Mirrors backend purchasing rules for UX only. The cart and checkout APIs re-validate
 * eligibility, licenses, stock and price on every call.
 */
export function usePurchaseGuard(product?: Pick<MarketplaceProduct, "purchasable" | "purchaseRestriction" | "availability">): GuardState {
  const { status, organization } = useAuthStore()
  const can = useCan()
  if (status === "idle" || status === "loading") return { ok: false, reason: "loading", message: "Loading…" }
  if (status !== "authenticated") return { ok: false, reason: "login", message: "Sign in as a verified buyer to purchase" }
  if (organization?.status === "suspended") return { ok: false, reason: "suspended", message: "Your account is suspended" }
  if (organization?.status !== "verified") return { ok: false, reason: "pending", message: "Purchasing unlocks after your organization is verified" }
  if (!can(PERMISSIONS.purchase)) return { ok: false, reason: "permission", message: "You don't have permission to purchase" }
  if (product && !product.purchasable) return { ok: false, reason: "restricted", message: product.purchaseRestriction ?? "Not available for your license type" }
  if (product?.availability === "out_of_stock") return { ok: false, reason: "unavailable", message: "Out of stock" }
  return { ok: true }
}
