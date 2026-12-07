import { api } from "@/lib/api/client"
import { createResource, useApiMutation, useApiQuery } from "@/lib/api/resource"
import type { CreditAccount, CreditNote, Invoice, Payment, Refund } from "@/types/domain"

export const invoices = createResource<Invoice>("invoices", "/buyer/invoices")
export const payments = createResource<Payment>("payments", "/buyer/payments")
export const creditNotes = createResource<CreditNote>("credit-notes", "/buyer/credit-notes")
export const refunds = createResource<Refund>("refunds", "/buyer/refunds")
export const creditAccounts = createResource<CreditAccount, { supplierId: string; requestedLimit: number; requestedDays: number; notes?: string }>("credit-accounts", "/buyer/credit-accounts")

export interface FinanceSummary { outstanding: number; overdue: number; dueThisWeek: number; paidThisMonth: number; creditLimit: number; creditAvailable: number }
export const useFinanceSummary = () => useApiQuery<FinanceSummary>(["invoices", "summary"], "/buyer/finance/summary")

/** Returns a gateway redirect for online methods, or records an offline payment for verification. */
export function usePayInvoice() {
  return useApiMutation(
    (b: { invoiceId: string; method: "gateway" | "bank_transfer" | "cheque"; provider?: string; reference?: string; proofFileId?: string; amount: number }) =>
      api.post<{ redirectUrl?: string; payment?: Payment }>(`/buyer/invoices/${b.invoiceId}/pay`, b),
    { invalidate: ["invoices", "payments", "orders", "analytics"] },
  )
}

export const downloadFinanceReport = (kind: "statement" | "aging" | "purchases" | "tax", params: { from: string; to: string; format: "pdf" | "xlsx" }) =>
  api.download(`/buyer/finance/reports/${kind}`, params, `${kind}-${params.from}-${params.to}.${params.format}`)
