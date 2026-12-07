"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { CheckCircle2, Download, Loader2, XCircle } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/common/page-header"
import { FileUpload } from "@/components/common/file-upload"
import { importApi, type ImportJob } from "@/features/products/api"
import { errorMessage } from "@/lib/api/errors"
import { num } from "@/lib/format"
import type { FileRef } from "@/types/domain"

export default function ProductImportPage() {
  const [file, setFile] = useState<FileRef[]>([])
  const [mode, setMode] = useState<"create" | "upsert">("upsert")
  const [submitForApproval, setSubmit] = useState(true)
  const [jobId, setJobId] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const qc = useQueryClient()

  const job = useQuery({
    queryKey: ["product-import", jobId],
    queryFn: () => importApi.status(jobId!),
    enabled: !!jobId,
    refetchInterval: (q) => {
      const s = (q.state.data as ImportJob | undefined)?.status
      return s === "completed" || s === "failed" ? false : 1500
    },
  })

  useEffect(() => {
    if (job.data?.status === "completed") qc.invalidateQueries({ queryKey: ["products"] })
  }, [job.data?.status, qc])

  async function start() {
    if (!file[0]) return
    setStarting(true)
    try {
      const j = await importApi.start(file[0].id, mode, submitForApproval)
      setJobId(j.id)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setStarting(false)
    }
  }

  const j = job.data
  const pct = j && j.totalRows ? Math.round((j.processedRows / j.totalRows) * 100) : 0

  return (
    <>
      <PageHeader
        title="Bulk import products"
        description="Upload a CSV or Excel file to create or update many products at once."
        actions={<Button variant="outline" onClick={() => importApi.template().catch((e) => toast.error(errorMessage(e)))}><Download /> Download template</Button>}
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">1. Upload file</CardTitle>
            <CardDescription>Use the template columns. One row per product or variant (variants share the parent SKU in the <code>parent_sku</code> column).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <FileUpload purpose="import" multiple={false} accept=".csv,.xlsx,.xls" maxSizeMb={20} value={file} onChange={setFile} />
            <div className="space-y-2">
              <Label>Import mode</Label>
              <RadioGroup value={mode} onValueChange={(v) => setMode(v as "create" | "upsert")}>
                <label className="flex items-start gap-2 text-sm"><RadioGroupItem value="upsert" className="mt-0.5" /> <span><b>Create & update</b> — rows matching an existing SKU update that product.</span></label>
                <label className="flex items-start gap-2 text-sm"><RadioGroupItem value="create" className="mt-0.5" /> <span><b>Create only</b> — rows with an existing SKU are reported as errors.</span></label>
              </RadioGroup>
            </div>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={submitForApproval} onCheckedChange={(c) => setSubmit(!!c)} /> Submit imported products for approval</label>
            <Button onClick={start} disabled={!file[0] || starting || (!!j && j.status !== "completed" && j.status !== "failed")}>
              {starting && <Loader2 className="animate-spin" />} Start import
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">2. Results</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {!j && <p className="text-sm text-muted-foreground">Import progress and row-level errors appear here. Imports run in the background, so you can leave this page.</p>}
            {j && (
              <>
                <div className="flex items-center gap-2 text-sm font-medium">
                  {j.status === "completed" ? <CheckCircle2 className="size-4 text-emerald-600" /> : j.status === "failed" ? <XCircle className="size-4 text-destructive" /> : <Loader2 className="size-4 animate-spin" />}
                  {j.status === "completed" ? "Import complete" : j.status === "failed" ? "Import failed" : `Processing ${num(j.processedRows)} of ${num(j.totalRows)} rows`}
                </div>
                <Progress value={pct} />
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-lg border p-3"><p className="text-xl font-semibold">{num(j.created)}</p><p className="text-xs text-muted-foreground">Created</p></div>
                  <div className="rounded-lg border p-3"><p className="text-xl font-semibold">{num(j.updated)}</p><p className="text-xs text-muted-foreground">Updated</p></div>
                  <div className="rounded-lg border p-3"><p className="text-xl font-semibold text-destructive">{num(j.failed)}</p><p className="text-xs text-muted-foreground">Failed</p></div>
                </div>
                {j.errors.length > 0 && (
                  <div className="max-h-72 overflow-auto rounded-lg border">
                    <Table>
                      <TableHeader><TableRow><TableHead>Row</TableHead><TableHead>Field</TableHead><TableHead>Error</TableHead></TableRow></TableHeader>
                      <TableBody>
                        {j.errors.map((e, i) => (
                          <TableRow key={i}><TableCell>{e.row}</TableCell><TableCell className="font-mono text-xs">{e.field ?? "—"}</TableCell><TableCell className="text-sm">{e.message}</TableCell></TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
                {j.status === "completed" && <Button asChild variant="outline"><Link href="/products">View products</Link></Button>}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  )
}
