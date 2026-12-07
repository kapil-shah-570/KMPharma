import type { Server as HttpServer } from "node:http"
import { Server } from "socket.io"
import { corsOrigins } from "../config/env.js"
import { logger } from "../lib/logger.js"
import { isRevoked, verifyAccess } from "../modules/auth/tokens.js"
import { Member, User } from "../modules/identity/models.js"

let io: Server | null = null

export const rooms = {
  user: (id: string) => `user:${id}`,
  org: (id: string) => `org:${id}`,
  admins: "admins",
  conversation: (id: string) => `conversation:${id}`,
}

/** Emit helper usable from services; no-op before the server starts (tests, workers). */
export function emitTo(room: string, event: string, payload: unknown) {
  io?.to(room).emit(event, payload)
}

type MembershipCheck = (conversationId: string, userId: string, orgId?: string) => Promise<boolean>
let canJoinConversation: MembershipCheck = async () => false
export const setConversationGuard = (fn: MembershipCheck) => (canJoinConversation = fn)

export function attachSockets(server: HttpServer) {
  io = new Server(server, { path: "/socket.io", cors: { origin: corsOrigins, credentials: true }, maxHttpBufferSize: 1e6 })
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined
      if (!token) return next(new Error("UNAUTHORIZED"))
      const c = verifyAccess(token) as ReturnType<typeof verifyAccess> & { exp?: number }
      if (await isRevoked(c.sid)) return next(new Error("UNAUTHORIZED"))
      // Suspended / disabled / removed accounts cannot open a realtime channel.
      const user = await User.findById(c.sub).select("status").lean()
      if (!user || user.status !== "active") return next(new Error("UNAUTHORIZED"))
      const member = await Member.findOne({ userId: c.sub }).select("orgId").lean()
      socket.data = { userId: c.sub, portal: c.portal, orgId: member?.orgId ? String(member.orgId) : undefined, exp: c.exp }
      next()
    } catch {
      next(new Error("UNAUTHORIZED"))
    }
  })
  io.on("connection", (socket) => {
    const { userId, portal, orgId, exp } = socket.data as { userId: string; portal: string; orgId?: string; exp?: number }
    // The socket lives only as long as the access token it was opened with: the client reconnects with a fresh one,
    // which re-checks revocation and account status (so a revoked session stops receiving events within minutes).
    const expiry = setTimeout(() => socket.disconnect(true), Math.max(0, (exp ?? 0) * 1000 - Date.now()))
    socket.on("disconnect", () => clearTimeout(expiry))
    socket.join(rooms.user(userId))
    if (orgId) socket.join(rooms.org(orgId))
    if (portal === "admin") socket.join(rooms.admins)
    socket.on("chat:join", async ({ conversationId }: { conversationId?: string }) => {
      if (typeof conversationId === "string" && (await canJoinConversation(conversationId, userId, orgId))) socket.join(rooms.conversation(conversationId))
    })
    socket.on("chat:leave", ({ conversationId }: { conversationId?: string }) => { if (typeof conversationId === "string") socket.leave(rooms.conversation(conversationId)) })
    socket.on("chat:typing", ({ conversationId }: { conversationId?: string }) => {
      if (typeof conversationId === "string" && socket.rooms.has(rooms.conversation(conversationId))) {
        socket.to(rooms.conversation(conversationId)).emit("chat:typing", { conversationId, userId })
      }
    })
  })
  logger.info("socket.io attached")
  return io
}
