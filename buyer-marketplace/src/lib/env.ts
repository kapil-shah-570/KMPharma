function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}. See .env.example.`)
  }
  return value
}

// NEXT_PUBLIC_* values must be referenced literally so Next.js can inline them.
export const env = {
  apiUrl: required("NEXT_PUBLIC_API_URL", process.env.NEXT_PUBLIC_API_URL),
  socketUrl: required("NEXT_PUBLIC_SOCKET_URL", process.env.NEXT_PUBLIC_SOCKET_URL),
  refreshCookieName: process.env.NEXT_PUBLIC_REFRESH_COOKIE_NAME || "kmp_buyer_rt",
  appName: process.env.NEXT_PUBLIC_APP_NAME || "Company Portal",
  currency: process.env.NEXT_PUBLIC_DEFAULT_CURRENCY || "NPR",
  locale: process.env.NEXT_PUBLIC_DEFAULT_LOCALE || "en-NP",
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "",
  supportPhone: process.env.NEXT_PUBLIC_SUPPORT_PHONE || "",
  companyPortalUrl: process.env.NEXT_PUBLIC_COMPANY_PORTAL_URL || "",
} as const
