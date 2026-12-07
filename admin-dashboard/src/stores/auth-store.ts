import { create } from "zustand"
import type { AdminUser } from "@/types/domain"

interface AuthState {
  accessToken: string | null
  user: AdminUser | null
  status: "idle" | "loading" | "authenticated" | "unauthenticated"
  setAccessToken: (t: string | null) => void
  setSession: (s: { accessToken?: string; user: AdminUser }) => void
  setStatus: (s: AuthState["status"]) => void
  clear: () => void
}

// Not persisted: tokens never touch web storage.
export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  user: null,
  status: "idle",
  setAccessToken: (accessToken) => set({ accessToken }),
  setSession: ({ accessToken, user }) => set((s) => ({ accessToken: accessToken ?? s.accessToken, user, status: "authenticated" })),
  setStatus: (status) => set({ status }),
  clear: () => set({ accessToken: null, user: null, status: "unauthenticated" }),
}))

/** UI hint only. Backend enforces every permission. */
export function useCan() {
  const permissions = useAuthStore((s) => s.user?.permissions)
  const role = useAuthStore((s) => s.user?.role)
  return (permission?: string) => !permission || role === "super_admin" || !!permissions?.includes(permission)
}
