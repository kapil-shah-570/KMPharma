"use client"

import { useState } from "react"
import { z } from "zod"
import { Copy, KeyRound, Loader2, Plus, Trash2, Webhook as WebhookIcon } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form } from "@/components/ui/form"
import { Switch } from "@/components/ui/switch"
import { FormSection } from "@/components/form/form-section"
import { CheckboxGroupField, TextField } from "@/components/form/fields"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { apiKeys, webhooks } from "@/features/organization/api"
import { useZodForm } from "@/hooks/use-zod-form"
import { ago, date } from "@/lib/format"
import type { ApiKey } from "@/types/domain"

const SCOPES = [
  { value: "products:read", label: "Read products" }, { value: "products:write", label: "Write products" },
  { value: "inventory:read", label: "Read inventory" }, { value: "inventory:write", label: "Write inventory (ERP sync)" },
  { value: "orders:read", label: "Read orders" }, { value: "orders:write", label: "Update orders" },
]
const EVENTS = [
  { value: "order.created", label: "Order created" }, { value: "order.updated", label: "Order updated" },
  { value: "rfq.created", label: "RFQ received" }, { value: "payment.received", label: "Payment received" },
  { value: "inventory.low_stock", label: "Low stock" }, { value: "product.status_changed", label: "Product approval" },
]

function NewKeyDialog() {
  const [open, setOpen] = useState(false)
  const [secret, setSecret] = useState<string | null>(null)
  const schema = z.object({ name: z.string().min(2, "Required"), scopes: z.array(z.string()).min(1, "Select at least one scope"), expiresAt: z.string().optional() })
  const form = useZodForm(schema, { name: "", scopes: [], expiresAt: "" })
  const create = apiKeys.useCreate({
    // API returns the plaintext secret exactly once on creation.
    onSuccess: (k) => setSecret((k as ApiKey & { secret?: string }).secret ?? null),
  })
  const close = () => { setOpen(false); setSecret(null); form.reset() }
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogTrigger asChild><Button size="sm"><Plus /> New API key</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{secret ? "Copy your API key" : "Create API key"}</DialogTitle>{secret && <DialogDescription>This is the only time the key is shown. Store it in your secrets manager.</DialogDescription>}</DialogHeader>
        {secret ? (
          <>
            <code className="block break-all rounded-md bg-muted p-3 font-mono text-sm">{secret}</code>
            <DialogFooter><Button variant="outline" onClick={() => { navigator.clipboard.writeText(secret); toast.success("Copied") }}><Copy /> Copy</Button><Button onClick={close}>Done</Button></DialogFooter>
          </>
        ) : (
          <Form {...form}>
            <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => create.mutate({ ...v, expiresAt: v.expiresAt || undefined }))}>
              <TextField control={form.control} name="name" label="Key name" required placeholder="e.g. ERP integration" />
              <CheckboxGroupField control={form.control} name="scopes" label="Scopes" options={SCOPES} />
              <TextField control={form.control} name="expiresAt" label="Expires on" type="date" />
              <DialogFooter><Button type="button" variant="outline" onClick={close}>Cancel</Button><Button type="submit" disabled={create.isPending}>{create.isPending && <Loader2 className="animate-spin" />} Create</Button></DialogFooter>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  )
}

function NewWebhookDialog() {
  const [open, setOpen] = useState(false)
  const schema = z.object({ url: z.url("Enter a valid URL").refine((u) => u.startsWith("https://"), "Must use https"), events: z.array(z.string()).min(1, "Select at least one event") })
  const form = useZodForm(schema, { url: "", events: [] })
  const create = webhooks.useCreate({ success: "Webhook added. The signing secret was emailed to the owner.", onSuccess: () => { setOpen(false); form.reset() } })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm"><Plus /> Add webhook</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Add webhook endpoint</DialogTitle><DialogDescription>Payloads are signed with HMAC-SHA256 in the X-Signature header.</DialogDescription></DialogHeader>
        <Form {...form}>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => create.mutate({ ...v, active: true }))}>
            <TextField control={form.control} name="url" label="Endpoint URL" required placeholder="https://erp.example.com/webhooks/marketplace" />
            <CheckboxGroupField control={form.control} name="events" label="Events" options={EVENTS} />
            <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={create.isPending}>{create.isPending && <Loader2 className="animate-spin" />} Add</Button></DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

export default function IntegrationsPage() {
  const keys = apiKeys.useList({ limit: 100 })
  const hooks = webhooks.useList({ limit: 100 })
  const revoke = apiKeys.useRemove({ success: "API key revoked" })
  const removeHook = webhooks.useRemove({ success: "Webhook removed" })
  const toggleHook = webhooks.useUpdate({ success: "Webhook updated" })
  return (
    <>
      <FormSection title="API keys" description="Server-to-server access for ERP, WMS and accounting integrations. Keys are scoped to your company only.">
        <div className="mb-3 flex justify-end"><NewKeyDialog /></div>
        <DataTable
          query={keys}
          columns={[
            { key: "n", header: "Name", cell: (k) => <span className="inline-flex items-center gap-2 font-medium"><KeyRound className="size-4 text-muted-foreground" /> {k.name}</span> },
            { key: "p", header: "Key", cell: (k) => <code className="font-mono text-xs">{k.prefix}••••••••</code> },
            { key: "s", header: "Scopes", hideOnMobile: true, cell: (k) => <span className="text-xs">{k.scopes.join(", ")}</span> },
            { key: "u", header: "Last used", hideOnMobile: true, cell: (k) => (k.lastUsedAt ? ago(k.lastUsedAt) : "Never") },
            { key: "e", header: "Expires", hideOnMobile: true, cell: (k) => date(k.expiresAt) },
            { key: "x", header: <span className="sr-only">Revoke</span>, align: "right", cell: (k) => <ConfirmDialog title={`Revoke ${k.name}?`} description="Integrations using this key stop working immediately." destructive confirmLabel="Revoke" onConfirm={() => revoke.mutateAsync(k.id)} trigger={<Button variant="ghost" size="icon" aria-label={`Revoke ${k.name}`}><Trash2 /></Button>} /> },
          ]}
          empty={{ title: "No API keys" }}
        />
      </FormSection>
      <FormSection title="Webhooks" description="Receive real-time events at your endpoint.">
        <div className="mb-3 flex justify-end"><NewWebhookDialog /></div>
        <DataTable
          query={hooks}
          columns={[
            { key: "u", header: "Endpoint", cell: (h) => <span className="inline-flex items-center gap-2 break-all font-mono text-xs"><WebhookIcon className="size-4 shrink-0 text-muted-foreground" /> {h.url}</span> },
            { key: "e", header: "Events", hideOnMobile: true, cell: (h) => <span className="text-xs">{h.events.join(", ")}</span> },
            { key: "s", header: "Status", cell: (h) => <div className="flex items-center gap-2"><Switch aria-label="Active" checked={h.active} onCheckedChange={(v) => toggleHook.mutate({ id: h.id, body: { active: v } })} /><StatusBadge status={h.active ? "active" : "inactive"} /></div> },
            { key: "x", header: <span className="sr-only">Remove</span>, align: "right", cell: (h) => <ConfirmDialog title="Remove webhook?" destructive confirmLabel="Remove" onConfirm={() => removeHook.mutateAsync(h.id)} trigger={<Button variant="ghost" size="icon" aria-label="Remove webhook"><Trash2 /></Button>} /> },
          ]}
          empty={{ title: "No webhooks" }}
        />
      </FormSection>
    </>
  )
}
