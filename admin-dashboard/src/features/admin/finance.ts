"use client"

import { api } from "@/lib/api/client"
import { createResource, useApiMutation, useApiQuery } from "@/lib/api/resource"
import type { Adjustment, CommissionLedgerEntry, CommissionRule, PaymentTxn, Plan, ReconciliationItem, ReconciliationRun, Refund, SellerBalance, Settlement, Subscription, SubscriptionInvoice } from "@/types/domain"

export const transactions = createResource<PaymentTxn>("finance-txns", "/admin/finance/transactions")
export const refunds = createResource<Refund>("finance-refunds", "/admin/finance/refunds")
export const balances = createResource<SellerBalance>("finance-balances", "/admin/finance/balances")
export const settlements = createResource<Settlement>("finance-settlements", "/admin/finance/settlements")
export const adjustments = createResource<Adjustment, { target: { type: Adjustment["target"]["type"]; id: string }; amount: number; direction: "credit" | "debit"; reason: string }>("finance-adjustments", "/admin/finance/adjustments")
export const reconRuns = createResource<ReconciliationRun, { gateway: string; periodStart: string; periodEnd: string; statementFileId: string }>("finance-recon", "/admin/finance/reconciliation")
export const useReconItems = (runId?: string, status?: string) => useApiQuery<ReconciliationItem[]>(["finance-recon", runId, "items", status], `/admin/finance/reconciliation/${runId}/items`, { status }, { enabled: !!runId })
export const useResolveReconItem = (runId: string) => useApiMutation((b: { itemId: string; resolution: string; createAdjustment: boolean }) => api.post(`/admin/finance/reconciliation/${runId}/items/${b.itemId}/resolve`, b), { success: "Item resolved", invalidate: ["finance-recon", "finance-adjustments"] })

export const commissionRules = createResource<CommissionRule, Partial<CommissionRule> & { scopeRefId?: string; reason: string }>("commission-rules", "/admin/commissions/rules")
export const commissionLedger = createResource<CommissionLedgerEntry>("commission-ledger", "/admin/commissions/ledger")
export function useCommissionPreview() {
  return useApiMutation((b: { sellerId?: string; categoryId?: string; amount: number; date?: string }) => api.post<{ rule: { id: string; name: string; version: number }; commission: number; transactionFee: number; net: number; explanation: string[] }>("/admin/commissions/preview", b))
}

export const plans = createResource<Plan>("plans", "/admin/subscriptions/plans")
export const subscriptions = createResource<Subscription>("subscriptions", "/admin/subscriptions")
export const subscriptionInvoices = createResource<SubscriptionInvoice>("subscription-invoices", "/admin/subscriptions/invoices")

export const downloadSettlementStatement = (id: string, number: string) => api.download(`/admin/finance/settlements/${id}/statement`, { format: "pdf" }, `${number}.pdf`)
