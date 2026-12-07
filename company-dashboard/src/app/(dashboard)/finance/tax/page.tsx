"use client"

import { useState } from "react"
import { Download, FileSpreadsheet, FileText, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Skeleton } from "@/components/ui/skeleton"
import { PageHeader } from "@/components/common/page-header"
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/common/date-range-filter"
import { ErrorState } from "@/components/common/states"
import { downloadStatement } from "@/features/finance/api"
import { useApiQuery } from "@/lib/api/resource"
import { errorMessage } from "@/lib/api/errors"
import { money } from "@/lib/format"

interface TaxSummary {
  rows: { rate: number; taxableValue: number; taxAmount: number; invoices: number }[]
  totals: { taxableValue: number; taxAmount: number; exemptValue: number; creditNoteAdjustments: number; netTaxPayable: number }
}

const REPORTS = [
  { kind: "tax", title: "Sales tax / VAT report", desc: "Invoice-level output tax by rate, with credit note adjustments." },
  { kind: "statement", title: "Account statement", desc: "Marketplace ledger: sales, commissions, fees, refunds and payouts." },
  { kind: "pnl", title: "Sales P&L summary", desc: "Revenue, discounts, commission and expiry losses for the period." },
  { kind: "receivables", title: "Receivables & aging", desc: "Outstanding invoices by buyer and aging bucket." },
] as const

export default function TaxPage() {
  const [range, setRange] = useState<RangeValue>(rangeFromPreset("30d"))
  const [busy, setBusy] = useState<string | null>(null)
  const q = useApiQuery<TaxSummary>(["invoices", "tax-summary"], "/company/finance/tax-summary", { from: range.from, to: range.to })

  async function dl(kind: (typeof REPORTS)[number]["kind"], format: "pdf" | "xlsx") {
    setBusy(`${kind}-${format}`)
    try {
      await downloadStatement(kind, { from: range.from, to: range.to, format })
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader title="Tax reports & statements" description="Generate filing-ready reports for any period." actions={<DateRangeFilter value={range} onChange={setRange} />} />
      <Card className="mb-6">
        <CardHeader><CardTitle className="text-base">Tax summary</CardTitle><CardDescription>{range.from} to {range.to}</CardDescription></CardHeader>
        <CardContent>
          {q.isLoading && <Skeleton className="h-40" />}
          {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
          {q.data && (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow><TableHead>Tax rate</TableHead><TableHead className="text-right">Invoices</TableHead><TableHead className="text-right">Taxable value</TableHead><TableHead className="text-right">Tax</TableHead></TableRow></TableHeader>
                <TableBody>
                  {q.data.rows.map((r) => (
                    <TableRow key={r.rate}><TableCell>{r.rate}%</TableCell><TableCell className="text-right">{r.invoices}</TableCell><TableCell className="text-right tabular-nums">{money(r.taxableValue)}</TableCell><TableCell className="text-right tabular-nums">{money(r.taxAmount)}</TableCell></TableRow>
                  ))}
                  <TableRow><TableCell colSpan={2}>Exempt sales</TableCell><TableCell className="text-right tabular-nums">{money(q.data.totals.exemptValue)}</TableCell><TableCell /></TableRow>
                  <TableRow><TableCell colSpan={3}>Credit note adjustments</TableCell><TableCell className="text-right tabular-nums text-destructive">−{money(q.data.totals.creditNoteAdjustments)}</TableCell></TableRow>
                  <TableRow className="font-semibold"><TableCell colSpan={3}>Net tax payable</TableCell><TableCell className="text-right tabular-nums">{money(q.data.totals.netTaxPayable)}</TableCell></TableRow>
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {REPORTS.map((r) => (
          <Card key={r.kind} className="gap-3">
            <CardHeader><CardTitle className="text-base">{r.title}</CardTitle><CardDescription>{r.desc}</CardDescription></CardHeader>
            <CardContent className="flex gap-2">
              <Button variant="outline" size="sm" disabled={!!busy} onClick={() => dl(r.kind, "pdf")}>{busy === `${r.kind}-pdf` ? <Loader2 className="animate-spin" /> : <FileText />} PDF</Button>
              <Button variant="outline" size="sm" disabled={!!busy} onClick={() => dl(r.kind, "xlsx")}>{busy === `${r.kind}-xlsx` ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />} Excel</Button>
            </CardContent>
          </Card>
        ))}
      </div>
      <p className="mt-4 flex items-center gap-1 text-xs text-muted-foreground"><Download className="size-3" /> Reports are generated server-side from posted transactions and reflect the selected period.</p>
    </>
  )
}
