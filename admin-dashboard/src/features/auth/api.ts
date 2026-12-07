import { api } from "@/lib/api/client"
import type { AdminUser, LoginEvent, Session } from "@/types/domain"

export interface SessionPayload { accessToken: string; user: AdminUser }

/** Admin login never completes without a second factor. */
export type LoginResult =
  | { twoFactorRequired: true; challengeId: string }
  | { enrolmentRequired: true; enrolmentToken: string }

export const authApi = {
  login: (body: { email: string; password: string }) => api.post<LoginResult>("/auth/login", { ...body, portal: "admin" }),
  verifyTwoFactorLogin: (body: { challengeId: string; code: string; recovery?: boolean }) => api.post<SessionPayload>("/auth/2fa/verify-login", body),
  enrolStart: (enrolmentToken: string) => api.post<{ qrCodeDataUrl: string; secret: string }>("/auth/2fa/enrol/start", { enrolmentToken }),
  enrolComplete: (body: { enrolmentToken: string; code: string }) => api.post<SessionPayload & { recoveryCodes: string[] }>("/auth/2fa/enrol/complete", body),
  me: () => api.get<{ user: AdminUser }>("/auth/me"),
  stepUp: (code: string, action?: string) => api.post<{ stepUpToken: string; expiresAt: string }>("/auth/step-up", { code, action }),
  logout: () => api.post("/auth/logout"),
  logoutAll: () => api.post("/auth/logout-all"),
  forgotPassword: (email: string) => api.post("/auth/forgot-password", { email, portal: "admin" }),
  resetPassword: (body: { token: string; password: string }) => api.post("/auth/reset-password", body),
  changePassword: (body: { currentPassword: string; newPassword: string }) => api.post("/auth/change-password", body),
  regenerateRecoveryCodes: () => api.post<{ recoveryCodes: string[] }>("/auth/2fa/recovery-codes"),
  sessions: () => api.get<Session[]>("/auth/sessions"),
  revokeSession: (id: string) => api.delete(`/auth/sessions/${id}`),
  loginHistory: (params?: object) => api.list<LoginEvent>("/auth/login-history", params),
  acceptInvite: (body: { token: string; name: string; password: string }) => api.post<{ enrolmentToken: string }>("/auth/accept-invite", body),
}
