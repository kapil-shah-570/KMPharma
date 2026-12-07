"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"
import { toast } from "sonner"
import { disconnectSocket, getSocket, SOCKET_EVENTS } from "@/lib/socket"
import { useAuthStore } from "@/stores/auth-store"
import type { AppNotification } from "@/types/domain"

/** Connects once authenticated and keeps React Query caches fresh from server events. */
export function SocketProvider({ children }: { children: React.ReactNode }) {
  const status = useAuthStore((s) => s.status)
  const qc = useQueryClient()

  useEffect(() => {
    if (status !== "authenticated") return
    const socket = getSocket()
    socket.connect()

    const onNotification = (n: AppNotification) => {
      qc.invalidateQueries({ queryKey: ["notifications"] })
      toast(n.title, { description: n.body })
    }
    const invalidate = (key: string) => () => qc.invalidateQueries({ queryKey: [key] })
    const onOrderNew = invalidate("orders")
    const onOrderUpdated = invalidate("orders")
    const onRfq = invalidate("rfqs")
    const onStock = invalidate("inventory-alerts")
    const onMessage = invalidate("conversations")
    // Shipment moved or changed status: order pages refresh (the tracking page also listens directly).
    const onShipment = invalidate("orders")

    socket.on(SOCKET_EVENTS.notification, onNotification)
    socket.on(SOCKET_EVENTS.orderNew, onOrderNew)
    socket.on(SOCKET_EVENTS.orderUpdated, onOrderUpdated)
    socket.on(SOCKET_EVENTS.rfqNew, onRfq)
    socket.on(SOCKET_EVENTS.rfqUpdated, onRfq)
    socket.on(SOCKET_EVENTS.stockAlert, onStock)
    socket.on(SOCKET_EVENTS.messageNew, onMessage)
    socket.on(SOCKET_EVENTS.shipmentUpdated, onShipment)

    return () => {
      socket.off(SOCKET_EVENTS.notification, onNotification)
      socket.off(SOCKET_EVENTS.orderNew, onOrderNew)
      socket.off(SOCKET_EVENTS.orderUpdated, onOrderUpdated)
      socket.off(SOCKET_EVENTS.rfqNew, onRfq)
      socket.off(SOCKET_EVENTS.rfqUpdated, onRfq)
      socket.off(SOCKET_EVENTS.stockAlert, onStock)
      socket.off(SOCKET_EVENTS.messageNew, onMessage)
      socket.off(SOCKET_EVENTS.shipmentUpdated, onShipment)
    }
  }, [status, qc])

  useEffect(() => {
    if (status === "unauthenticated") disconnectSocket()
  }, [status])

  return <>{children}</>
}
