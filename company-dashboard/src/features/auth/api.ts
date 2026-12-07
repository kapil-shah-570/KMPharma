import { api } from "@/lib/api/client"
import type { Organization, Session, User } from "@/types/domain"

export interface SessionPayload {
  accessToken: string
  user: User
  organization: Organization
}

export type LoginResult = SessionPayload | { twoFactorRequired: true; challengeId: string; method: "totp" | "sms" }

export const authApi = {
  login: (body: { email: string; password: string; rememberDevice?: boolean }) =>
    api.post<LoginResult>("/auth/login", { ...body, portal: "company" }),
  /** Email one-time code: purpose "login" signs in; "signup" proves the email before registration. */
  sendEmailCode: (body: { email: string; purpose: "login" | "signup" }) => api.post<{ sent: boolean; expiresInSeconds: number; resendAfterSeconds: number }>("/auth/email-otp/send", body),
  verifyEmailCode: (body: { email: string; code: string; purpose: "login" }) => api.post<LoginResult>("/auth/email-otp/verify", body),
  verifySignupEmail: (body: { email: string; code: string }) => api.post<{ verified: true; emailToken: string }>("/auth/email-otp/verify", { ...body, purpose: "signup" }),
  verifyTwoFactorLogin: (body: { challengeId: string; code: string; recovery?: boolean }) =>
    api.post<SessionPayload>("/auth/2fa/verify-login", body),
  register: (body: RegisterPayload) => api.post<SessionPayload>("/auth/register", { ...body, portal: "company" }),
  me: () => api.get<{ user: User; organization: Organization }>("/auth/me"),
  logout: () => api.post("/auth/logout"),
  logoutAll: () => api.post("/auth/logout-all"),
  forgotPassword: (email: string) => api.post("/auth/forgot-password", { email, portal: "company" }),
  resetPassword: (body: { token: string; password: string }) => api.post("/auth/reset-password", body),
  verifyEmail: (token: string) => api.post("/auth/verify-email", { token }),
  resendEmailVerification: () => api.post("/auth/verify-email/resend"),
  sendPhoneCode: () => api.post("/auth/verify-phone/send"),
  verifyPhone: (code: string) => api.post("/auth/verify-phone", { code }),
  setupTwoFactor: () => api.post<{ qrCodeDataUrl: string; secret: string }>("/auth/2fa/setup"),
  enableTwoFactor: (code: string) => api.post<{ recoveryCodes: string[] }>("/auth/2fa/enable", { code }),
  disableTwoFactor: (body: { code: string; password: string }) => api.post("/auth/2fa/disable", body),
  changePassword: (body: { currentPassword: string; newPassword: string }) => api.post("/auth/change-password", body),
  sessions: () => api.get<Session[]>("/auth/sessions"),
  revokeSession: (id: string) => api.delete(`/auth/sessions/${id}`),
  acceptInvite: (body: { token: string; name: string; password: string; phone?: string }) =>
    api.post<SessionPayload>("/auth/accept-invite", body),
}

export interface RegisterPayload {
  owner: { name: string; email: string; phone: string; password?: string; designation: string }
  /** Single-use token from Google sign-in for new users (replaces the password). */
  googleToken?: string
  /** Token from verifySignupEmail: required unless signing up with Google. */
  emailToken?: string
  company: {
    legalName: string
    type: "manufacturer" | "pharmaceutical_company" | "authorized_distributor"
    registrationNumber: string
    panVatNumber: string
    officialEmail: string
    phone: string
    website?: string
  }
  address: { line1: string; line2?: string; country: string; province: string; district: string; city: string; postalCode?: string }
  acceptTerms: true
}
