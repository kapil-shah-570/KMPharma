import { createResource } from "@/lib/api/resource"
import type { ReorderSuggestion } from "@/types/domain"

/** Suggestions computed server-side from purchase history + inventory levels. Never auto-ordered. */
export const reorderSuggestions = createResource<ReorderSuggestion>("reorder", "/buyer/reorder/suggestions")
