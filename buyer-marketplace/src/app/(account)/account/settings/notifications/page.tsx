"use client"

import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { FormSection } from "@/components/form/form-section"
import { PageSkeleton, ErrorState } from "@/components/common/states"
import { useNotificationPrefs, useSaveNotificationPrefs } from "@/features/organization/api"
import type { NotificationPreferences } from "@/types/domain"

const EVENTS: { key: string; label: string; description: string }[] = [
  { key: "order_update", label: "Order updates", description: "Confirmations, rejections, partial fulfilment" },
  { key: "shipment", label: "Shipments & delivery", description: "Dispatch, out for delivery, delivered" },
  { key: "quotation", label: "Quotations", description: "New quotes and counteroffers on your RFQs" },
  { key: "approval", label: "Purchase approvals", description: "POs awaiting your approval and decisions" },
  { key: "payment", label: "Invoices & payments", description: "New invoices, due-date reminders, refunds" },
  { key: "price_drop", label: "Offers & price drops", description: "On favourite products and suppliers" },
  { key: "inventory", label: "Inventory alerts", description: "Low stock, near expiry, reorder suggestions" },
  { key: "messages", label: "Messages", description: "New messages from suppliers" },
  { key: "compliance", label: "Compliance & licenses", description: "License expiry and account status (email always on)" },
]

export default function NotificationSettingsPage() {
  const q = useNotificationPrefs()
  const save = useSaveNotificationPrefs()
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null)
  useEffect(() => { if (q.data) setPrefs(q.data) }, [q.data])

  if (q.isLoading || (!prefs && !q.error)) return <PageSkeleton rows={4} />
  if (q.error || !prefs) return <ErrorState error={q.error} onRetry={() => q.refetch()} />

  const get = (k: string) => prefs.channels[k] ?? { inApp: true, email: true, sms: false }
  const set = (k: string, ch: "inApp" | "email" | "sms", v: boolean) => setPrefs({ channels: { ...prefs.channels, [k]: { ...get(k), [ch]: v } } })

  return (
    <FormSection title="Notification preferences" description="Choose how you're notified. SMS may incur carrier charges.">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader><TableRow><TableHead>Event</TableHead><TableHead className="text-center">In-app</TableHead><TableHead className="text-center">Email</TableHead><TableHead className="text-center">SMS</TableHead></TableRow></TableHeader>
          <TableBody>
            {EVENTS.map((e) => (
              <TableRow key={e.key}>
                <TableCell><p className="font-medium">{e.label}</p><p className="text-xs text-muted-foreground">{e.description}</p></TableCell>
                {(["inApp", "email", "sms"] as const).map((ch) => (
                  <TableCell key={ch} className="text-center">
                    <Switch aria-label={`${e.label} via ${ch}`} checked={get(e.key)[ch]} disabled={e.key === "compliance" && ch === "email"} onCheckedChange={(v) => set(e.key, ch, v)} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="mt-4 flex justify-end"><Button onClick={() => save.mutate(prefs)} disabled={save.isPending}>{save.isPending && <Loader2 className="animate-spin" />} Save preferences</Button></div>
    </FormSection>
  )
}
