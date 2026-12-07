"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { z } from "zod"
import { Loader2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form, FormItem, FormLabel } from "@/components/ui/form"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { FileUpload } from "@/components/common/file-upload"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { SelectField, TextField, TextareaField } from "@/components/form/fields"
import { tickets } from "@/features/support/api"
import { useListParams } from "@/hooks/use-list-params"
import { useZodForm } from "@/hooks/use-zod-form"
import { ago, humanize } from "@/lib/format"
import type { FileRef } from "@/types/domain"

const CATEGORIES = ["account", "orders", "payments", "products", "technical", "compliance", "other"] as const
const PRIORITIES = ["low", "medium", "high", "urgent"] as const

const schema = z.object({
  subject: z.string().min(5, "At least 5 characters"),
  category: z.enum(CATEGORIES),
  priority: z.enum(PRIORITIES),
  reference: z.string().optional(),
  message: z.string().min(20, "Please describe the issue (min 20 characters)"),
})

function NewTicket() {
  const [open, setOpen] = useState(false)
  const [files, setFiles] = useState<FileRef[]>([])
  const router = useRouter()
  const form = useZodForm(schema, { subject: "", category: "orders", priority: "medium", reference: "", message: "" })
  const create = tickets.useCreate({ success: "Ticket created", onSuccess: (t) => router.push(`/account/support/${t.id}`) })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus /> New ticket</Button></DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>Contact marketplace support</DialogTitle></DialogHeader>
        <Form {...form}>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => create.mutate({ ...v, reference: v.reference || undefined, attachmentIds: files.map((f) => f.id) }))}>
            <TextField control={form.control} name="subject" label="Subject" required />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <SelectField control={form.control} name="category" label="Category" options={opts(CATEGORIES)} />
              <SelectField control={form.control} name="priority" label="Priority" options={opts(PRIORITIES)} />
              <TextField control={form.control} name="reference" label="Order / RFQ no." />
            </div>
            <TextareaField control={form.control} name="message" label="Describe the issue" required rows={5} />
            <FormItem><FormLabel>Attachments</FormLabel><FileUpload purpose="attachment" value={files} onChange={setFiles} /></FormItem>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={create.isPending}>{create.isPending && <Loader2 className="animate-spin" />} Submit</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

function Tickets() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = tickets.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search tickets…" filters={[
        { key: "status", label: "Status", options: opts(["open", "in_progress", "awaiting_reply", "resolved", "closed"]) },
        { key: "category", label: "Category", options: opts(CATEGORIES) },
      ]} />
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        rowHref={(t) => `/account/support/${t.id}`}
        columns={[
          { key: "s", header: "Ticket", cell: (t) => <div><Link href={`/account/support/${t.id}`} className="font-medium hover:underline">{t.subject}</Link><p className="text-xs text-muted-foreground">{t.number}</p></div> },
          { key: "c", header: "Category", hideOnMobile: true, cell: (t) => humanize(t.category) },
          { key: "p", header: "Priority", cell: (t) => <StatusBadge tone={t.priority === "urgent" ? "danger" : t.priority === "high" ? "warning" : "neutral"} label={humanize(t.priority)} /> },
          { key: "d", header: "Opened", hideOnMobile: true, cell: (t) => ago(t.createdAt) },
          { key: "st", header: "Status", cell: (t) => <StatusBadge status={t.status} /> },
        ]}
        empty={{ title: "No support tickets", description: "Need help with an order, payment, license verification or your account? Open a ticket." }}
      />
    </>
  )
}

export default function SupportPage() {
  return (
    <>
      <PageHeader title="Support" description="Get help from the marketplace team." actions={<NewTicket />} />
      <Suspense><Tickets /></Suspense>
    </>
  )
}
