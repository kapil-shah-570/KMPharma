import "dotenv/config"
import { z } from "zod"

const bool = z.enum(["true", "false"]).transform((v) => v === "true")

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  API_PREFIX: z.string().default("/api/v1"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  COOKIE_DOMAIN: z.string().optional().transform((v) => v || undefined),
  // Number of trusted reverse proxies in front of the API. 0 = ignore X-Forwarded-For (prevents IP spoofing that
  // bypasses rate limits). Set to the real hop count in production (e.g. 1 behind a single load balancer / nginx).
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  MONGODB_URI: z.string().min(1),
  REDIS_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_STEPUP_SECRET: z.string().min(32),
  ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, "base64").length === 32, "ENCRYPTION_KEY must be 32 bytes base64"),
  ACCESS_TOKEN_TTL: z.string().default("15m"),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(30),
  ADMIN_REFRESH_TOKEN_TTL_HOURS: z.coerce.number().default(12),
  STEP_UP_TTL_SECONDS: z.coerce.number().default(300),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET_PRIVATE: z.string().default("kmpharma-private"),
  S3_BUCKET_PUBLIC: z.string().default("kmpharma-public"),
  S3_PUBLIC_BASE_URL: z.string().default(""),
  S3_ACCESS_KEY_ID: z.string().default(""),
  S3_SECRET_ACCESS_KEY: z.string().default(""),
  S3_FORCE_PATH_STYLE: bool.default("true"),
  // auto = S3 when reachable, otherwise local disk (development only; production always uses S3 in auto mode).
  STORAGE_DRIVER: z.enum(["auto", "s3", "local"]).default("auto"),
  LOCAL_STORAGE_DIR: z.string().default(".storage"),
  // Public base URL of this API (used for links to locally stored files).
  API_PUBLIC_URL: z.string().default("http://localhost:4000"),
  SIGNED_URL_TTL_SECONDS: z.coerce.number().default(300),
  SMTP_URL: z.string().default("smtp://localhost:1025"),
  MAIL_FROM: z.string().default("KM Pharma <no-reply@localhost>"),
  SMS_PROVIDER: z.enum(["log", "http"]).default("log"),
  SMS_API_URL: z.string().optional(),
  SMS_API_TOKEN: z.string().optional(),
  COMPANY_APP_URL: z.string().default("http://localhost:3000"),
  BUYER_APP_URL: z.string().default("http://localhost:3001"),
  ADMIN_APP_URL: z.string().default("http://localhost:3002"),
  ESEWA_PRODUCT_CODE: z.string().default("EPAYTEST"),
  ESEWA_SECRET_KEY: z.string().default(""),
  ESEWA_FORM_URL: z.string().default(""),
  ESEWA_STATUS_URL: z.string().default(""),
  KHALTI_SECRET_KEY: z.string().default(""),
  KHALTI_BASE_URL: z.string().default("https://dev.khalti.com/api/v2"),
  // Google sign-in (OAuth 2.0 / OpenID Connect). Leave empty to disable the "Continue with Google" button.
  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),
  // Must exactly match an "Authorized redirect URI" in Google Cloud Console.
  GOOGLE_REDIRECT_URI: z.string().default("http://localhost:4000/api/v1/auth/google/callback"),
  PAYMENT_RETURN_BASE_URL: z.string().default("http://localhost:4000/api/v1/payments/return"),
  DEFAULT_CURRENCY: z.string().default("NPR"),
  CHECKOUT_RESERVATION_MINUTES: z.coerce.number().default(15),
  APPROVAL_RESERVATION_HOURS: z.coerce.number().default(48),
})

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors)
  process.exit(1)
}

export const env = parsed.data
// Staging is internet-facing too: it gets production security defaults (Secure cookies, HSTS, no /docs, generic errors).
export const isProd = env.NODE_ENV === "production" || env.NODE_ENV === "staging"
export const isTest = env.NODE_ENV === "test"
export const corsOrigins = env.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean)

/**
 * Deployment sanity check. On a hosting platform (Render sets RENDER=true; others are caught via NODE_ENV) a database
 * address pointing at this machine (localhost / 127.0.0.1) can never work: it means the laptop .env was copied.
 * Stop with an explanation instead of a wall of connection errors.
 */
const deployed = !!process.env.RENDER || isProd
if (deployed && !isTest) {
  const local = (u: string) => /\/\/(?:[^@/]*@)?(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::|\/|$)/i.test(u)
  const problems: string[] = []
  if (local(env.MONGODB_URI)) problems.push("MONGODB_URI points to localhost. Use a hosted MongoDB (e.g. MongoDB Atlas: mongodb+srv://USER:PASS@cluster.xxxxx.mongodb.net/kmpharma).")
  if (local(env.REDIS_URL)) problems.push("REDIS_URL points to localhost. Use a hosted Redis (Render Key Value internal URL, or Upstash rediss://…).")
  if (process.env.RENDER && env.NODE_ENV !== "production") problems.push(`NODE_ENV is "${env.NODE_ENV}". Set NODE_ENV=production (secure cookies, HSTS, no /docs, generic errors).`)
  if (problems.length) {
    console.error(`\n❌ Deployment configuration problem (set these in your host's Environment settings, not in a committed file):\n - ${problems.join("\n - ")}\n`)
    process.exit(1)
  }
}
