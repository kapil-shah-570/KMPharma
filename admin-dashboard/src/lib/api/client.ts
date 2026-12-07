import axios, { AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from "axios"
import { env } from "@/lib/env"
import { useAuthStore } from "@/stores/auth-store"
import { useStepUp } from "@/stores/step-up-store"
import { toApiError } from "./errors"
import type { ApiSuccess, Paginated } from "@/types/api"

/**
 * Centralized API client.
 * - Access token lives in memory only (Zustand, not persisted).
 * - Refresh token is an httpOnly cookie managed by the API; sent via withCredentials.
 * - Concurrent 401s share a single refresh request.
 */
export const http = axios.create({
  baseURL: env.apiUrl,
  withCredentials: true,
  timeout: 30_000,
  headers: { "X-Client-App": "admin-portal" },
})

http.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken
  if (token) config.headers.Authorization = `Bearer ${token}`
  const stepUp = useStepUp.getState().valid()
  if (stepUp) config.headers["X-Step-Up-Token"] = stepUp
  return config
})

let refreshPromise: Promise<string | null> | null = null

const postRefresh = () =>
  axios.post<ApiSuccess<{ accessToken: string }>>(`${env.apiUrl}/auth/refresh`, {}, { withCredentials: true, headers: { "X-Client-App": "admin-portal" } })

/** Runs fn while holding a cross-tab lock (falls back to running directly where Web Locks are unavailable). */
function withRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined
  // request() resolves with the callback's awaited result; the DOM typings don't model that flattening.
  return locks ? (locks.request("kmp-auth-refresh", fn) as unknown as Promise<T>) : fn()
}

export async function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    // Every tab shares one refresh cookie, and the API revokes the whole session when an already-rotated refresh
    // token is presented. Serialize refreshes across tabs (Web Locks) so a second tab only refreshes after the first
    // tab's rotated cookie is stored; otherwise opening the portal in two tabs at once signs the user out.
    refreshPromise = withRefreshLock(postRefresh)
      .then((res) => {
        const token = res.data.data.accessToken
        useAuthStore.getState().setAccessToken(token)
        return token
      })
      .catch(() => null)
      .finally(() => {
        refreshPromise = null
      })
  }
  return refreshPromise
}

const NO_REFRESH = ["/auth/login", "/auth/refresh", "/auth/2fa/verify-login", "/auth/step-up"]

http.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    const original = error.config as (InternalAxiosRequestConfig & { _retry?: boolean; _stepUp?: boolean }) | undefined
    const status = error.response?.status
    const url = original?.url ?? ""

    if (status === 401 && original && !original._retry && !NO_REFRESH.some((p) => url.includes(p))) {
      original._retry = true
      const token = await refreshAccessToken()
      if (token) {
        original.headers.Authorization = `Bearer ${token}`
        return http(original)
      }
      useAuthStore.getState().clear()
      if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
        window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`
      }
    }

    const code = (error.response?.data as { error?: { code?: string } } | undefined)?.error?.code

    // Sensitive operation: ask for a fresh MFA code, then replay the request once.
    if (status === 403 && code === "STEP_UP_REQUIRED" && original && !original._stepUp) {
      original._stepUp = true
      try {
        const token = await useStepUp.getState().request()
        original.headers["X-Step-Up-Token"] = token
        return http(original)
      } catch (e) {
        return Promise.reject(toApiError(e))
      }
    }
    if (status === 403 && code === "STEP_UP_INVALID") useStepUp.getState().clear()

    if (typeof window !== "undefined") {
      if (status === 401 && code === "SESSION_EXPIRED") {
        useAuthStore.getState().clear()
        window.location.href = `/login?reason=expired&next=${encodeURIComponent(window.location.pathname)}`
      }
      if (status === 403 && code === "ADMIN_SUSPENDED") {
        useAuthStore.getState().clear()
        window.location.href = "/login?reason=suspended"
      }
      if (status === 403 && code === "MFA_ENROLMENT_REQUIRED") window.location.href = "/setup-2fa"
    }
    return Promise.reject(toApiError(error))
  },
)

/** Thin typed helpers that unwrap the API envelope. */
/**
 * Identical GETs already in flight share one network request (e.g. several components mounting at once).
 * Requests with an AbortSignal are not shared, so cancelling one caller never cancels another.
 */
const inflight = new Map<string, Promise<unknown>>()
function sharedGet<R>(url: string, config?: AxiosRequestConfig): Promise<R> {
  if (config?.signal || config?.responseType) return http.get(url, config).then((r) => r.data as R)
  const key = `${url}?${JSON.stringify(config?.params ?? {})}`
  const existing = inflight.get(key)
  if (existing) return existing as Promise<R>
  const p = http.get(url, config).then((r) => r.data as R).finally(() => inflight.delete(key))
  inflight.set(key, p)
  return p
}

export const api = {
  async get<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
    const body = await sharedGet<ApiSuccess<T>>(url, config)
    return body.data
  },
  async list<T>(url: string, params?: object): Promise<Paginated<T>> {
    const res = { data: await sharedGet<ApiSuccess<T[]>>(url, { params }) }
    return {
      items: res.data.data,
      meta: res.data.meta ?? { page: 1, limit: res.data.data.length, total: res.data.data.length, totalPages: 1 },
    }
  },
  async post<T>(url: string, body?: unknown, config?: AxiosRequestConfig): Promise<T> {
    const res = await http.post<ApiSuccess<T>>(url, body, config)
    return res.data.data
  },
  async put<T>(url: string, body?: unknown): Promise<T> {
    const res = await http.put<ApiSuccess<T>>(url, body)
    return res.data.data
  },
  async patch<T>(url: string, body?: unknown): Promise<T> {
    const res = await http.patch<ApiSuccess<T>>(url, body)
    return res.data.data
  },
  async delete<T = void>(url: string): Promise<T> {
    const res = await http.delete<ApiSuccess<T>>(url)
    return res.data.data
  },
  /** Multipart upload with progress. */
  async upload<T>(url: string, form: FormData, onProgress?: (pct: number) => void): Promise<T> {
    const res = await http.post<ApiSuccess<T>>(url, form, {
      headers: { "Content-Type": "multipart/form-data" },
      onUploadProgress: (e) => e.total && onProgress?.(Math.round((e.loaded / e.total) * 100)),
    })
    return res.data.data
  },
  /** Download a file (CSV/XLSX/PDF export) and trigger a browser save. */
  async download(url: string, params?: object, fallbackName = "export"): Promise<void> {
    const res = await http.get(url, { params, responseType: "blob" })
    const disposition = res.headers["content-disposition"] as string | undefined
    const match = disposition?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i)
    const name = match ? decodeURIComponent(match[1]) : fallbackName
    const href = URL.createObjectURL(res.data as Blob)
    const a = document.createElement("a")
    a.href = href
    a.download = name
    a.click()
    URL.revokeObjectURL(href)
  },
}
