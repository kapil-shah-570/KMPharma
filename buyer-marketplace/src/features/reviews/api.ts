import { createResource } from "@/lib/api/resource"
import type { SupplierReview } from "@/types/domain"

export interface ReviewInput {
  orderId: string
  ratings: SupplierReview["ratings"]
  comment?: string
}
/** Backend enforces: one review per completed order, reviewer belongs to buying org, rate limits, moderation queue. */
export const reviews = createResource<SupplierReview, ReviewInput>("reviews", "/buyer/reviews")
