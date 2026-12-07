import type { Types } from "mongoose"
import { effectiveEligibility } from "../auth/auth.service.js"
import { activeRules } from "../compliance/rules.model.js"

type Cls = "otc" | "prescription" | "controlled" | "narcotic"
export interface BuyerLike { _id: Types.ObjectId | string; type: string; status: string; eligibility?: unknown; eligibilityOverrides?: unknown }
export interface ProductLike { status: string; prescriptionClass: string; restricted?: boolean; restriction?: { allowedBuyerTypes?: string[] } | null; registration?: { status?: string } | null }
export interface SellerLike { status: string }

export interface Eligibility { purchasable: boolean; reason?: string; priceVisible: boolean; visibility: "visible" | "login_required" | "verification_required" | "not_eligible" }

/**
 * Single decision point for whether a viewer may see wholesale prices and buy a product.
 * Rules: product must be active with a non-invalid registration; seller verified; buyer verified;
 * buyer's verified licenses permit the class; regulatory matrix permits buyer type × class;
 * product-level restrictions limit buyer types.
 */
export async function evaluate(buyer: BuyerLike | null, product: ProductLike, seller: SellerLike, preloaded?: Awaited<ReturnType<typeof activeRules>>): Promise<Eligibility> {
  if (!buyer) return { purchasable: false, priceVisible: false, visibility: "login_required", reason: "Sign in as a verified buyer" }
  if (buyer.status !== "verified") return { purchasable: false, priceVisible: false, visibility: "verification_required", reason: "Purchasing unlocks after verification" }
  const cls = product.prescriptionClass as Cls
  if (product.status !== "active" || ["invalid", "expired"].includes(product.registration?.status ?? "")) return { purchasable: false, priceVisible: false, visibility: "not_eligible", reason: "Product is not available" }
  if (seller.status !== "verified") return { purchasable: false, priceVisible: false, visibility: "not_eligible", reason: "Supplier is not currently active" }
  const licensed = effectiveEligibility(buyer) as Record<string, boolean>
  if (!licensed[cls]) return { purchasable: false, priceVisible: false, visibility: "not_eligible", reason: "Your verified licenses do not cover this product class" }
  const rules = preloaded ?? (await activeRules())
  if (!rules.matrix[buyer.type]?.[cls]) return { purchasable: false, priceVisible: false, visibility: "not_eligible", reason: "Not permitted for your organization type" }
  if (product.restricted && !(product.restriction?.allowedBuyerTypes ?? []).includes(buyer.type)) return { purchasable: false, priceVisible: false, visibility: "not_eligible", reason: "Restricted product" }
  return { purchasable: true, priceVisible: true, visibility: "visible" }
}

/** Buyer org type → pricing category. */
export function buyerCategory(type: string) {
  if (["retail_pharmacy", "medical_store"].includes(type)) return "pharmacy"
  if (["hospital", "nursing_home", "healthcare_institution"].includes(type)) return "hospital"
  if (["clinic", "diagnostic_center"].includes(type)) return "clinic"
  if (type === "distributor") return "distributor"
  return "wholesaler"
}

/** Derives license-based eligibility flags from verified licenses (run after each license decision). */
export function eligibilityFromLicenses(buyerType: string, verifiedTypes: string[], required: Record<string, string[]>) {
  const has = (t: string) => verifiedTypes.includes(t)
  const base = (required[buyerType] ?? []).every(has) && (required[buyerType]?.length ?? 0) > 0
  return {
    otc: base || has("business_license"),
    prescription: base,
    controlled: base && (has("narcotic_license") || ["hospital", "distributor", "wholesaler", "retail_pharmacy", "nursing_home"].includes(buyerType)),
    narcotic: base && has("narcotic_license"),
    wholesaleResale: base && ["wholesaler", "distributor"].includes(buyerType) && has("wholesale_license"),
  }
}
