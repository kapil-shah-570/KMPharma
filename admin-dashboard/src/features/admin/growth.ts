import { createResource } from "@/lib/api/resource"
import type { Announcement, Banner, Coupon, NotificationTemplate, Placement, SellerPromotion, Ticket } from "@/types/domain"

export const sellerPromotions = createResource<SellerPromotion>("seller-promotions", "/admin/promotions/seller")
/** Backend rejects placements for products that are restricted, controlled/narcotic, unregistered or from non-verified sellers. */
export const placements = createResource<Placement, { kind: Placement["kind"]; targetId: string; slot: Placement["slot"]; position: number; startsAt: string; endsAt: string }>("placements", "/admin/promotions/placements")
export const banners = createResource<Banner, Omit<Banner, "id" | "status" | "impressions" | "clicks" | "image"> & { imageId: string }, Partial<Omit<Banner, "id" | "status" | "impressions" | "clicks" | "image">> & { status?: "active" | "paused" }>("banners", "/admin/promotions/banners")
export const coupons = createResource<Coupon, Omit<Coupon, "id" | "usedCount" | "status">>("coupons", "/admin/promotions/coupons")

export const announcements = createResource<Announcement, Pick<Announcement, "title" | "body" | "audience" | "buyerTypes" | "channels" | "scheduledAt">>("announcements", "/admin/communications/announcements")
export const templates = createResource<NotificationTemplate>("templates", "/admin/communications/templates")
export const tickets = createResource<Ticket>("tickets", "/admin/support/tickets")
