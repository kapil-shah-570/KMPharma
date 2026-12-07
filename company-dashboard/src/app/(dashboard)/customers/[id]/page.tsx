"use client"

import { use, useState } from "react"
import Link from "next/link"
import { BadgeCheck, CreditCard, Loader2, MessageSquare } from "lucide-react"
import { z } from "zod"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form } from "@/components/ui/form"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary } from "@/components/common/states"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { SelectField, TextField, TextareaField } from "@/components/form/fields"
import { customers, type CreditTermsInput } from "@/features/customers/api"
import { orders } from "@/features/orders/api"
import { priceRules } from "@/features/pricing/api"
import { PriceRuleDialog } from "@/features/pricing/price-rule-dialog"
import { invoices } from "@/features/finance/api"
import { conversations, useStartConversation } from "@/features/messages/api"
import { useZodForm } from "@/hooks/use-zod-form"
import { ago, date, money, num } from "@/lib/format"
import { env } from "@/lib/env"
import { PERMISSIONS } from "@/lib/permissions"
import type { Customer } from "@/types/domain"

function CreditDialog({ c }: { c: Customer }) {
  const [open, setOpen] = useState(false)
  const schema = z.object({ creditLimit: z.number({ error: "Required" }).min(0), creditDays: z.number({ error: "Required" }).int().min(0).max(180), status: z.enum(["approved", "suspended"]), notes: z.string().optional() })
  const form = useZodForm(schema, { creditLimit: c.creditLimit ?? (undefined as unknown as number), creditDays: c.creditDays ?? 30, status: c.creditStatus === "suspended" ? "suspended" : "approved", notes: "" })
  const save = customers.useAction<CreditTermsInput>("credit-terms", { success: "Credit terms saved", onSuccess: () => setOpen(false) })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline"><CreditCard /> Credit terms</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Credit terms for {c.name}</DialogTitle>
          <DialogDescription>{c.creditStatus === "requested" ? "The buyer has requested credit." : "Approved credit lets the buyer order on invoice."}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => save.mutate({ id: c.id, body: v }))}>
            <div className="grid grid-cols-2 gap-4">
              <TextField control={form.control} name="creditLimit" label={`Credit limit (${env.currency})`} type="number" required />
              <TextField control={form.control} name="creditDays" label="Credit period (days)" type="number" required />
            </div>
            <SelectField control={form.control} name="status" label="Status" options={[{ value: "approved", label: "Approved" }, { value: "suspended", label: "Suspended" }]} />
            <TextareaField control={form.control} name="notes" label="Internal notes" rows={2} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={save.isPending}>{save.isPending && <Loader2 className="animate-spin" />} Save</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return <Card className="gap-1 p-4"><p className="text-xs text-muted-foreground">{label}</p><p className={`text-xl font-semibold tabular-nums ${warn ? "text-amber-700" : ""}`}>{value}</p></Card>
}

export default function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = customers.useOne(id)
  const [ordersPage, setOrdersPage] = useState(1)
  const orderList = orders.useList({ buyerId: id, page: ordersPage, limit: 10, sort: "-placedAt" })
  const rules = priceRules.useList({ customerId: id, limit: 50 })
  const inv = invoices.useList({ buyerId: id, status: "outstanding", limit: 50, sort: "dueAt" })
  const convos = conversations.useList({ participantId: id, limit: 20, sort: "-updatedAt" })
  const chat = useStartConversation()

  return (
    <QueryBoundary query={q}>
      {(c) => (
        <>
          <PageHeader
            title={<span className="flex items-center gap-2">{c.name} {c.verified && <BadgeCheck className="size-5 text-primary" aria-label="Verified buyer" />}</span>}
            description={<span className="capitalize">{c.type}{c.licenseNumber ? ` · License ${c.licenseNumber}` : ""}</span>}
            actions={
              <>
                <Can permission={PERMISSIONS.messagesUse}><Button variant="outline" onClick={() => chat.mutate({ type: "buyer", participantId: c.id })} disabled={chat.isPending}><MessageSquare /> Message</Button></Can>
                <Can permission={PERMISSIONS.customersWrite}><CreditDialog c={c} /></Can>
              </>
            }
          />
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <Stat label="Total orders" value={num(c.totalOrders)} />
            <Stat label="Total spend" value={money(c.totalSpend)} />
            <Stat label="Outstanding" value={money(c.outstandingBalance)} warn={c.outstandingBalance > 0} />
            <Stat label="Credit limit" value={c.creditStatus === "approved" ? `${money(c.creditLimit)} · ${c.creditDays}d` : "—"} />
            <Stat label="Last order" value={date(c.lastOrderAt)} />
          </div>
          <Tabs defaultValue="orders">
            <TabsList className="flex-wrap">
              <TabsTrigger value="orders">Purchase history</TabsTrigger>
              <TabsTrigger value="prices">Price lists</TabsTrigger>
              <TabsTrigger value="balance">Outstanding</TabsTrigger>
              <TabsTrigger value="comms">Communication</TabsTrigger>
              <TabsTrigger value="profile">Profile</TabsTrigger>
            </TabsList>
            <TabsContent value="orders" className="mt-4">
              <DataTable
                query={orderList}
                params={{ page: ordersPage }}
                setParams={(p) => p.page && setOrdersPage(Number(p.page))}
                rowHref={(o) => `/orders/${o.id}`}
                columns={[
                  { key: "n", header: "Order", cell: (o) => <span className="font-medium">{o.number}</span> },
                  { key: "d", header: "Date", cell: (o) => date(o.placedAt) },
                  { key: "i", header: "Items", align: "right", cell: (o) => num(o.items.length) },
                  { key: "t", header: "Total", align: "right", cell: (o) => money(o.total, o.currency) },
                  { key: "s", header: "Status", cell: (o) => <StatusBadge status={o.status} /> },
                ]}
                empty={{ title: "No orders yet" }}
              />
            </TabsContent>
            <TabsContent value="prices" className="mt-4 space-y-3">
              <Can permission={PERMISSIONS.pricingWrite}><div className="flex justify-end"><PriceRuleDialog trigger={<Button size="sm">Add negotiated price</Button>} /></div></Can>
              <DataTable
                query={rules}
                columns={[
                  { key: "n", header: "Rule", cell: (r) => r.name },
                  { key: "p", header: "Product", cell: (r) => r.product.name },
                  { key: "pr", header: "Price", align: "right", cell: (r) => money(r.tiers[0]?.unitPrice) },
                  { key: "e", header: "Effective", cell: (r) => `${date(r.effectiveFrom)} → ${r.effectiveTo ? date(r.effectiveTo) : "open"}` },
                  { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
                ]}
                empty={{ title: "No customer-specific prices", description: "This customer pays your standard or category prices." }}
              />
            </TabsContent>
            <TabsContent value="balance" className="mt-4">
              <DataTable
                query={inv}
                rowHref={(i) => `/finance?search=${i.number}`}
                columns={[
                  { key: "n", header: "Invoice", cell: (i) => <span className="font-medium">{i.number}</span> },
                  { key: "o", header: "Order", cell: (i) => <Link href={`/orders/${i.order.id}`} className="hover:underline">{i.order.number}</Link> },
                  { key: "d", header: "Due", cell: (i) => date(i.dueAt) },
                  { key: "t", header: "Total", align: "right", cell: (i) => money(i.total) },
                  { key: "b", header: "Balance", align: "right", cell: (i) => <b>{money(i.balance)}</b> },
                  { key: "s", header: "Status", cell: (i) => <StatusBadge status={i.status} /> },
                ]}
                empty={{ title: "No outstanding invoices" }}
              />
            </TabsContent>
            <TabsContent value="comms" className="mt-4">
              <DataTable
                query={convos}
                rowHref={(cv) => `/messages?c=${cv.id}`}
                columns={[
                  { key: "s", header: "Subject", cell: (cv) => <span className="font-medium">{cv.subject}</span> },
                  { key: "t", header: "Type", cell: (cv) => <span className="capitalize">{cv.type}</span> },
                  { key: "l", header: "Last message", cell: (cv) => <span className="line-clamp-1 text-muted-foreground">{cv.lastMessage?.text ?? "—"}</span> },
                  { key: "u", header: "Updated", cell: (cv) => ago(cv.updatedAt) },
                ]}
                empty={{ title: "No conversations yet" }}
              />
            </TabsContent>
            <TabsContent value="profile" className="mt-4">
              <Card>
                <CardHeader><CardTitle className="text-base">Business profile</CardTitle></CardHeader>
                <CardContent>
                  <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
                    <div><dt className="text-muted-foreground">Type</dt><dd className="font-medium capitalize">{c.type}</dd></div>
                    <div><dt className="text-muted-foreground">License</dt><dd className="font-medium">{c.licenseNumber ?? "—"}</dd></div>
                    <div><dt className="text-muted-foreground">Verification</dt><dd>{c.verified ? <StatusBadge status="verified" /> : <StatusBadge status="pending" />}</dd></div>
                    <div><dt className="text-muted-foreground">Email</dt><dd className="font-medium">{c.email ?? "—"}</dd></div>
                    <div><dt className="text-muted-foreground">Phone</dt><dd className="font-medium">{c.phone ?? "—"}</dd></div>
                    <div><dt className="text-muted-foreground">Address</dt><dd className="font-medium">{c.address ? [c.address.line1, c.address.city, c.address.district, c.address.province].join(", ") : "—"}</dd></div>
                  </dl>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </>
      )}
    </QueryBoundary>
  )
}
