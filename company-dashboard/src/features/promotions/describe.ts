import { money, num } from "@/lib/format"
import type { Promotion } from "@/types/domain"

export function describePromo(p: Pick<Promotion, "type" | "value" | "buyQty" | "getQty" | "minQty" | "minOrderValue">) {
  switch (p.type) {
    case "percentage": return `${p.value}% off`
    case "fixed_amount": return `${money(p.value)} off / unit`
    case "quantity_discount": return `${p.value}% off on ${num(p.minQty)}+ units`
    case "buy_x_get_y": return `Buy ${p.buyQty} get ${p.getQty} free`
    case "bulk_order": return `${p.value}% off orders over ${money(p.minOrderValue)}`
  }
}
