import { createResource } from "@/lib/api/resource"
import type { PriceHistoryEntry, PriceRule } from "@/types/domain"
import type { PriceRuleInput } from "./schema"

export const priceRules = createResource<PriceRule, PriceRuleInput>("price-rules", "/company/pricing/rules")
export const priceHistory = createResource<PriceHistoryEntry>("price-history", "/company/pricing/history")
