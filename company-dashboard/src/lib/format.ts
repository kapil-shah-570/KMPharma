import { format, formatDistanceToNow, parseISO } from "date-fns"
import { env } from "@/lib/env"

export function money(value: number | undefined | null, currency: string = env.currency) {
  if (value === undefined || value === null || Number.isNaN(value)) return "—"
  return new Intl.NumberFormat(env.locale, { style: "currency", currency, maximumFractionDigits: 2 }).format(value)
}

export function compactMoney(value: number, currency: string = env.currency) {
  return new Intl.NumberFormat(env.locale, { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(value)
}

export function num(value: number | undefined | null) {
  if (value === undefined || value === null) return "—"
  return new Intl.NumberFormat(env.locale).format(value)
}

export function pct(value: number | undefined | null, digits = 1) {
  if (value === undefined || value === null) return "—"
  return `${value.toFixed(digits)}%`
}

export function date(value?: string | Date | null, pattern = "dd MMM yyyy") {
  if (!value) return "—"
  const d = typeof value === "string" ? parseISO(value) : value
  return Number.isNaN(d.getTime()) ? "—" : format(d, pattern)
}

export function dateTime(value?: string | Date | null) {
  return date(value, "dd MMM yyyy, HH:mm")
}

export function ago(value?: string | null) {
  if (!value) return "—"
  return formatDistanceToNow(parseISO(value), { addSuffix: true })
}

export function humanize(value?: string | null) {
  if (!value) return "—"
  return value.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`
}

export function initials(name?: string) {
  return (name ?? "?").split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("")
}
