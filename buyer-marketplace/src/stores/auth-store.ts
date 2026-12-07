import { create } from "zustand"
import type { BuyerOrganization as Organization, User } from "@/types/domain"

interface AuthState {
  accessToken: string | null
  user: User | null
  organization: Organization | null
  /** "idle" before bootstrap, "ready" once /auth/me resolved or failed */
  status: "idle" | "loading" | "authenticated" | "unauthenticated"
  setAccessToken: (t: string | null) => void
  setSession: (s: { accessToken?: string; user: User; organization: Organization }) => void
  setOrganization: (o: Organization) => void
  setStatus: (s: AuthState["status"]) => void
  clear: () => void
}

// Intentionally NOT persisted: tokens never touch localStorage.
export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  user: null,
  organization: null,
  status: "idle",
  setAccessToken: (accessToken) => set({ accessToken }),
  setSession: ({ accessToken, user, organization }) =>
    set((s) => ({ accessToken: accessToken ?? s.accessToken, user, organization, status: "authenticated" })),
  setOrganization: (organization) => set({ organization }),
  setStatus: (status) => set({ status }),
  clear: () => set({ accessToken: null, user: null, organization: null, status: "unauthenticated" }),
}))

export function useCan() {
  const permissions = useAuthStore((s) => s.user?.permissions)
  const role = useAuthStore((s) => s.user?.role)
  return (permission?: string) => !permission || role === "owner" || !!permissions?.includes(permission)
}
