"use client"

import { useState } from "react"
import { z } from "zod"
import { FileCheck2, Loader2, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { SelectField, TextField } from "@/components/form/fields"
import { FileUpload } from "@/components/common/file-upload"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState, ErrorState } from "@/components/common/states"
import { Skeleton } from "@/components/ui/skeleton"
import { licenses } from "@/features/organization/api"
import { useZodForm } from "@/hooks/use-zod-form"
import { date } from "@/lib/format"
import type { FileRef, LicenseDocument } from "@/types/domain"
import { differenceInDays, parseISO } from "date-fns"

export const LICENSE_TYPES: { value: LicenseDocument["type"]; label: string }[] = [
  { value: "business_license", label: "Business / trade registration license" },
  { value: "pharmacy_license", label: "Pharmacy license (DDA)" },
  { value: "institutional_license", label: "Hospital / clinic / institutional license" },
  { value: "wholesale_license", label: "Wholesale / distribution license" },
  { value: "narcotic_license", label: "Narcotic & psychotropic license" },
  { value: "other_certificate", label: "Other supporting document" },
]

const schema = z
  .object({
    type: z.enum(["business_license", "pharmacy_license", "institutional_license", "wholesale_license", "narcotic_license", "other_certificate"]),
    number: z.string().min(2, "Required"),
    issuedBy: z.string().optional(),
    issuedAt: z.string().optional(),
    expiresAt: z.string().optional(),
  })
  .refine((v) => v.type === "other_certificate" || !!v.expiresAt, {
    path: ["expiresAt"],
    message: "Expiry date is required for licenses",
  })
  .refine((v) => !v.expiresAt || !v.issuedAt || v.expiresAt > v.issuedAt, { path: ["expiresAt"], message: "Must be after issue date" })

function AddLicenseDialog() {
  const [open, setOpen] = useState(false)
  const [files, setFiles] = useState<FileRef[]>([])
  const [fileError, setFileError] = useState(false)
  const create = licenses.useCreate({ success: "Document submitted for verification", invalidate: ["organization"], onSuccess: () => { setOpen(false); setFiles([]); form.reset() } })
  const form = useZodForm(schema, { type: "pharmacy_license", number: "", issuedBy: "", issuedAt: "", expiresAt: "" })

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button><Plus /> Add document</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Add regulatory document</DialogTitle></DialogHeader>
        <Form {...form}>
          <form
            className="space-y-4"
            onSubmit={form.handleSubmit((v) => {
              if (!files[0]) return setFileError(true)
              create.mutate({ ...v, issuedAt: v.issuedAt || undefined, expiresAt: v.expiresAt || undefined, fileId: files[0].id })
            })}
          >
            <SelectField control={form.control} name="type" label="Document type" options={LICENSE_TYPES} required />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="number" label="License / certificate number" required />
              <TextField control={form.control} name="issuedBy" label="Issuing authority" placeholder="e.g. Department of Drug Administration" />
              <TextField control={form.control} name="issuedAt" label="Issue date" type="date" />
              <TextField control={form.control} name="expiresAt" label="Expiry date" type="date" />
            </div>
            <FormItem>
              <FormLabel>Document file<span className="text-destructive">*</span></FormLabel>
              <FileUpload purpose="license" multiple={false} accept=".pdf,.jpg,.jpeg,.png" value={files} onChange={(f) => { setFiles(f); setFileError(false) }} />
              {fileError && <FormMessage>Please upload the document</FormMessage>}
            </FormItem>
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

export function LicenseManager({ allowDelete = true }: { allowDelete?: boolean }) {
  const list = licenses.useList({ limit: 100 })
  const remove = licenses.useRemove({ success: "Document removed", invalidate: ["organization"] })

  return (
    <div className="space-y-4">
      <div className="flex justify-end"><AddLicenseDialog /></div>
      {list.isLoading && <div className="space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-16" />)}</div>}
      {list.error && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
      {list.data?.items.length === 0 && (
        <EmptyState icon={FileCheck2} title="No documents yet" description="Upload your pharmacy, institutional or wholesale license and supporting documents for verification. Your license determines which products you can buy." />
      )}
      <ul className="space-y-2">
        {list.data?.items.map((l) => {
          const days = l.expiresAt ? differenceInDays(parseISO(l.expiresAt), new Date()) : null
          return (
            <li key={l.id} className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center">
              <FileCheck2 className="hidden size-5 shrink-0 text-primary sm:block" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{LICENSE_TYPES.find((t) => t.value === l.type)?.label} · {l.number}</p>
                <p className="text-sm text-muted-foreground">
                  {l.issuedBy ? `${l.issuedBy} · ` : ""}Expires {date(l.expiresAt)}
                  {days !== null && days <= 30 && <span className={days < 0 ? "text-destructive" : "text-amber-700"}> ({days < 0 ? "expired" : `${days} days left`})</span>}
                </p>
                {l.status === "rejected" && l.rejectionReason && <p className="mt-1 text-sm text-destructive">Rejected: {l.rejectionReason}</p>}
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={l.status} />
                <Button asChild variant="outline" size="sm"><a href={l.file.url} target="_blank" rel="noreferrer">View</a></Button>
                {allowDelete && l.status !== "verified" && (
                  <ConfirmDialog
                    title="Remove document?"
                    description="This document will be withdrawn from verification."
                    destructive
                    confirmLabel="Remove"
                    onConfirm={() => remove.mutateAsync(l.id)}
                    trigger={<Button variant="ghost" size="icon" aria-label="Remove document"><Trash2 /></Button>}
                  />
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
