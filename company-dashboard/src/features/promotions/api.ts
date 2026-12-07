"use client"

import { api } from "@/lib/api/client"
import { createResource, useApiMutation } from "@/lib/api/resource"
import type { DiscountPreview, Promotion } from "@/types/domain"
import type { PromotionInput } from "./schema"

export const promotions = createResource<Promotion, PromotionInput>("promotions", "/company/promotions")

export interface PreviewInput {
  customerId?: string
  buyerCategory?: string
  promotionId?: string
  /** Unsaved promotion to preview while editing */
  draft?: PromotionInput
  lines: { productId: string; quantity: number }[]
}

/** Server-side calculation — same engine used at checkout, including regulated caps. */
export function usePreviewDiscount() {
  return useApiMutation((body: PreviewInput) => api.post<DiscountPreview>("/company/promotions/preview", body))
}
