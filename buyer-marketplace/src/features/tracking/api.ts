"use client"

import { useEffect } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api/client"
import { getSocket, SOCKET_EVENTS } from "@/lib/socket"
import type { ShipmentTracking, TrackingPoint } from "@/types/domain"

const key = (id: string) => ["tracking", id] as const

/**
 * Live shipment tracking: initial load over HTTP, then positions/status pushed over the socket
 * ("shipment:location" / "shipment:updated"). A 60 s poll is a safety net if the socket drops.
 */
export function useShipmentTracking(id: string) {
  const qc = useQueryClient()
  const query = useQuery({
    queryKey: key(id),
    queryFn: ({ signal }) => api.get<ShipmentTracking>(`/buyer/shipments/${id}/tracking`, { signal }),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data && ["delivered", "returned"].includes(q.state.data.status) ? false : 60_000),
  })

  useEffect(() => {
    if (!id) return
    const socket = getSocket()
    type Push = { shipmentId: string; status: ShipmentTracking["status"]; currentLocation?: TrackingPoint; eta?: string }
    const onLocation = (p: Push) => {
      if (p.shipmentId !== id) return
      // Apply the new position instantly, then refresh the full view (timeline) in the background.
      qc.setQueryData<ShipmentTracking>(key(id), (old) => old && { ...old, status: p.status, eta: p.eta ?? old.eta, currentLocation: p.currentLocation ?? old.currentLocation, route: p.currentLocation ? [...old.route, p.currentLocation].slice(-200) : old.route })
      qc.invalidateQueries({ queryKey: key(id) })
    }
    const onUpdated = (p: Push) => { if (p.shipmentId === id) qc.invalidateQueries({ queryKey: key(id) }) }
    socket.on(SOCKET_EVENTS.shipmentLocation, onLocation)
    socket.on(SOCKET_EVENTS.shipmentUpdated, onUpdated)
    return () => {
      socket.off(SOCKET_EVENTS.shipmentLocation, onLocation)
      socket.off(SOCKET_EVENTS.shipmentUpdated, onUpdated)
    }
  }, [id, qc])

  return query
}
