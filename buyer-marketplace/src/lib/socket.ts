import { io, type Socket } from "socket.io-client"
import { env } from "@/lib/env"
import { refreshAccessToken } from "@/lib/api/client"
import { useAuthStore } from "@/stores/auth-store"

let socket: Socket | null = null

/** Single shared authenticated socket. Server scopes rooms by organization. */
export function getSocket(): Socket {
  if (socket) return socket
  socket = io(env.socketUrl, {
    path: "/socket.io",
    withCredentials: true,
    autoConnect: false,
    transports: ["websocket", "polling"],
    auth: (cb) => cb({ token: useAuthStore.getState().accessToken }),
  })
  // The server closes the socket when the access token expires: refresh and reconnect.
  socket.on("disconnect", async (reason) => {
    if (reason !== "io server disconnect" || useAuthStore.getState().status !== "authenticated") return
    const token = await refreshAccessToken()
    if (token) socket?.connect()
  })
  socket.on("connect_error", async (err) => {
    if (err.message === "UNAUTHORIZED") {
      const token = await refreshAccessToken()
      if (token) socket?.connect()
    }
  })
  return socket
}

export function disconnectSocket() {
  socket?.disconnect()
  socket = null
}

export const SOCKET_EVENTS = {
  notification: "notification:new",
  messageNew: "chat:message",
  messageRead: "chat:read",
  typing: "chat:typing",
  joinConversation: "chat:join",
  leaveConversation: "chat:leave",
  orderUpdated: "order:updated",
  orderNew: "order:new",
  rfqNew: "rfq:new",
  rfqUpdated: "rfq:updated",
  stockAlert: "inventory:alert",
  shipmentLocation: "shipment:location",
  shipmentUpdated: "shipment:updated",
} as const
