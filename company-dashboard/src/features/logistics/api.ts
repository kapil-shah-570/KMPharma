import { createResource } from "@/lib/api/resource"
import type { DeliveryPartner, Shipment } from "@/types/domain"

export interface CreateShipmentInput {
  orderId: string
  warehouseId: string
  items: { orderItemId: string; quantity: number }[]
  deliveryPartnerId?: string
  trackingNumber?: string
  coldChain: boolean
  documentIds: string[]
  notes?: string
}

export const shipments = createResource<Shipment, CreateShipmentInput>("shipments", "/company/shipments")
export const deliveryPartners = createResource<DeliveryPartner>("delivery-partners", "/company/delivery-partners")
