"use client"

import { api } from "@/lib/api/client"
import { createResource, useApiMutation, useApiQuery } from "@/lib/api/resource"
import type { CreditNote, Invoice, Payment, Refund, Settlement } from "@/types/domain"

export const invoices = createResource<Invoice>("invoices", "/company/invoices")
export const creditNotes = createResource<CreditNote, { invoiceId: string; amount: number; reason: string }>("credit-notes", "/company/credit-notes")
export const payments = createResource<Payment, { invoiceId: string; amount: number; method: Payment["method"]; reference: string; receivedAt: string }>("payments", "/company/payments")
export const refunds = createResource<Refund>("refunds", "/company/refunds")
export const settlements = createResource<Settlement>("settlements", "/company/settlements")

export interface FinanceSummary {
  receivables: number
  overdue: number
  collectedThisPeriod: number
  pendingSettlement: number
  commissionThisPeriod: number
  aging: { bucket: "current" | "1_30" | "31_60" | "61_90" | "90_plus"; amount: number }[]
}

export function useFinanceSummary(params?: { from?: string; to?: string }) {
  return useApiQuery<FinanceSummary>(["invoices", "summary"], "/company/finance/summary", params)
}

export function useSendReminder() {
  return useApiMutation((invoiceId: string) => api.post(`/company/invoices/${invoiceId}/remind`), { success: "Payment reminder sent" })
}

export interface SettlementDetail extends Settlement {
  lines: { orderId: string; orderNumber: string; grossAmount: number; commissionRate: number; commission: number; fees: number; tax: number; net: number }[]
}

export function useSettlement(id?: string) {
  return useApiQuery<SettlementDetail>(["settlements", id], `/company/settlements/${id}`, undefined, { enabled: !!id })
}

export function downloadStatement(kind: "tax" | "pnl" | "statement" | "receivables", params: { from: string; to: string; format: "pdf" | "xlsx" | "csv" }) {
  return api.download(`/company/finance/reports/${kind}`, params, `${kind}-${params.from}-${params.to}.${params.format}`)
}
