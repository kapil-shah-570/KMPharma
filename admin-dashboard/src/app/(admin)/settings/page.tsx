"use client"

import { Suspense, useEffect, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { AlertTriangle, KeyRound, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ErrorState, PageSkeleton } from "@/components/common/states"
import { saveSettingsSection, useSettings } from "@/features/admin/admins"
import { api } from "@/lib/api/client"
import { useApiMutation } from "@/lib/api/resource"
import { dateTime } from "@/lib/format"
import type { PlatformSettings } from "@/types/domain"

type Section = keyof Omit<PlatformSettings, "updatedAt" | "updatedBy">

function useSave<K extends Section>(section: K) {
  return useApiMutation((b: PlatformSettings[K] & { reason: string }) => saveSettingsSection(section, b), { success: "Settings saved", invalidate: ["settings"] })
}

function SaveBar({ onSave, pending, dirty }: { onSave: (reason: string) => void; pending: boolean; dirty: boolean }) {
  const [reason, setReason] = useState("")
  return (
    <div className="mt-4 flex flex-col gap-2 border-t pt-4 sm:flex-row sm:items-end">
      <div className="flex-1 space-y-1"><Label htmlFor="cr">Reason for change (audit log)</Label><Input id="cr" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      <Button disabled={!dirty || reason.trim().length < 5 || pending} onClick={() => onSave(reason.trim())}>{pending && <Loader2 className="animate-spin" />} Save changes</Button>
    </div>
  )
}

function F({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return <div className="space-y-1"><Label>{label}</Label>{children}{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
}

function SectionForm<K extends Section>({ section, initial, render }: { section: K; initial: PlatformSettings[K]; render: (v: PlatformSettings[K], set: (p: Partial<PlatformSettings[K]>) => void) => React.ReactNode }) {
  const [v, setV] = useState(initial)
  // Reset only when the server value actually changes (refetches return new object references with equal content).
  const initialKey = JSON.stringify(initial)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setV(initial), [initialKey])
  const save = useSave(section)
  const dirty = JSON.stringify(v) !== JSON.stringify(initial)
  return <>{render(v, (p) => setV((x) => ({ ...x, ...p })))}<SaveBar dirty={dirty} pending={save.isPending} onSave={(reason) => save.mutate({ ...v, reason })} /></>
}

function GatewayCredentials({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false)
  const [merchantId, setM] = useState("")
  const [secret, setS] = useState("")
  const rotate = useApiMutation((b: { merchantId: string; secretKey: string }) => api.put(`/admin/settings/api/gateways/${id}/credentials`, b), { success: "Credentials rotated", invalidate: ["settings"], onSuccess: () => { setOpen(false); setM(""); setS("") } })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline"><KeyRound /> Rotate credentials</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{name} credentials</DialogTitle><DialogDescription>Write-only. Stored encrypted on the server and never displayed again.</DialogDescription></DialogHeader>
        <div className="space-y-3"><F label="Merchant ID"><Input value={merchantId} onChange={(e) => setM(e.target.value)} autoComplete="off" /></F><F label="Secret key"><Input type="password" value={secret} onChange={(e) => setS(e.target.value)} autoComplete="new-password" /></F></div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!merchantId || secret.length < 8 || rotate.isPending} onClick={() => rotate.mutate({ merchantId, secretKey: secret })}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Settings() {
  const q = useSettings()
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const tab = sp.get("tab") ?? "marketplace"
  if (q.isPending) return <PageSkeleton rows={4} />
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const s = q.data
  return (
    <>
      <p className="mb-4 text-xs text-muted-foreground">Last changed {dateTime(s.updatedAt)} by {s.updatedBy.name}. All changes require MFA confirmation and are audit-logged.</p>
      <Tabs value={tab} onValueChange={(t) => router.replace(`${pathname}?tab=${t}`)}>
        <TabsList className="flex-wrap">
          {["marketplace", "tax", "policies", "commission", "notifications", "security", "api", "maintenance"].map((t) => <TabsTrigger key={t} value={t} className="capitalize">{t === "api" ? "API & gateways" : t}</TabsTrigger>)}
        </TabsList>
        <TabsContent value="marketplace" className="mt-4"><Card><CardHeader><CardTitle className="text-base">Marketplace</CardTitle></CardHeader><CardContent>
          <SectionForm section="marketplace" initial={s.marketplace} render={(v, set) => (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <F label="Marketplace name"><Input value={v.name} onChange={(e) => set({ name: e.target.value })} /></F>
              <F label="Country"><Input value={v.country} onChange={(e) => set({ country: e.target.value })} /></F>
              <F label="Currency (ISO 4217)" hint="Changing currency does not convert historical records."><Input value={v.currency} maxLength={3} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} /></F>
              <F label="Timezone"><Input value={v.timezone} onChange={(e) => set({ timezone: e.target.value })} /></F>
              <F label="Support email"><Input value={v.supportEmail} onChange={(e) => set({ supportEmail: e.target.value })} /></F>
              <F label="Support phone"><Input value={v.supportPhone} onChange={(e) => set({ supportPhone: e.target.value })} /></F>
            </div>
          )} />
        </CardContent></Card></TabsContent>
        <TabsContent value="tax" className="mt-4"><Card><CardHeader><CardTitle className="text-base">Tax configuration</CardTitle><CardDescription>Applies to platform fees and payouts. Product tax rates are set per product by sellers.</CardDescription></CardHeader><CardContent>
          <SectionForm section="tax" initial={s.tax} render={(v, set) => (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <F label="VAT rate on platform fees (%)"><Input type="number" min={0} max={100} value={v.vatRate} onChange={(e) => set({ vatRate: Number(e.target.value) })} /></F>
              <F label="TDS withheld on payouts (%)"><Input type="number" min={0} max={100} value={v.tdsOnPayoutPct} onChange={(e) => set({ tdsOnPayoutPct: Number(e.target.value) })} /></F>
              <F label="Platform tax registration no."><Input value={v.taxRegistrationNumber} onChange={(e) => set({ taxRegistrationNumber: e.target.value })} /></F>
              <label className="flex items-center gap-2 pt-6 text-sm"><Switch checked={v.vatInclusiveDisplay} onCheckedChange={(c) => set({ vatInclusiveDisplay: c })} /> Display prices VAT-inclusive</label>
            </div>
          )} />
        </CardContent></Card></TabsContent>
        <TabsContent value="policies" className="mt-4"><Card><CardHeader><CardTitle className="text-base">Policies</CardTitle></CardHeader><CardContent>
          <SectionForm section="policies" initial={s.policies} render={(v, set) => (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <F label="Default return window (days)"><Input type="number" min={0} value={v.returnWindowDays} onChange={(e) => set({ returnWindowDays: Number(e.target.value) })} /></F>
                <F label="Minimum remaining shelf life at dispatch (months)"><Input type="number" min={0} value={v.minShelfLifeMonths} onChange={(e) => set({ minShelfLifeMonths: Number(e.target.value) })} /></F>
              </div>
              <label className="flex items-start gap-3 rounded-lg border p-3 text-sm"><Switch className="mt-0.5" checked={v.publicPricing !== false} onCheckedChange={(c) => set({ publicPricing: c })} /><span><span className="font-medium">Show prices to everyone</span><span className="block text-muted-foreground">Guests and unverified buyers see MRP, the standard price after discount and the % off on product cards. Contract and buyer-category prices stay private; controlled and narcotic products never show a public price. Buying still requires a verified account.</span></span></label>
              <F label="Product listing policy"><Textarea rows={5} value={v.product} onChange={(e) => set({ product: e.target.value })} /></F>
              <F label="Seller policy"><Textarea rows={5} value={v.seller} onChange={(e) => set({ seller: e.target.value })} /></F>
              <F label="Buyer policy"><Textarea rows={5} value={v.buyer} onChange={(e) => set({ buyer: e.target.value })} /></F>
            </div>
          )} />
        </CardContent></Card></TabsContent>
        <TabsContent value="commission" className="mt-4"><Card><CardHeader><CardTitle className="text-base">Commission & settlement</CardTitle><CardDescription>Commission rates themselves are managed as versioned rules under Commissions.</CardDescription></CardHeader><CardContent>
          <SectionForm section="commission" initial={s.commission} render={(v, set) => (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <F label="Settlement cycle"><Select value={v.settlementCycle} onValueChange={(c) => set({ settlementCycle: c as typeof v.settlementCycle })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="weekly">Weekly</SelectItem><SelectItem value="biweekly">Every 2 weeks</SelectItem><SelectItem value="monthly">Monthly</SelectItem></SelectContent></Select></F>
              <F label="Payout hold after delivery (days)" hint="Covers the return window."><Input type="number" min={0} value={v.payoutHoldDays} onChange={(e) => set({ payoutHoldDays: Number(e.target.value) })} /></F>
              <F label="Minimum payout"><Input type="number" min={0} value={v.minPayout} onChange={(e) => set({ minPayout: Number(e.target.value) })} /></F>
            </div>
          )} />
        </CardContent></Card></TabsContent>
        <TabsContent value="notifications" className="mt-4"><Card><CardHeader><CardTitle className="text-base">Notification settings</CardTitle></CardHeader><CardContent>
          <SectionForm section="notifications" initial={s.notifications} render={(v, set) => (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <F label="Email sender address"><Input value={v.emailFrom} onChange={(e) => set({ emailFrom: e.target.value })} /></F>
              <F label="SMS sender ID"><Input value={v.smsSenderId} onChange={(e) => set({ smsSenderId: e.target.value })} /></F>
              <F label="Critical alert recipients (comma separated)"><Input value={v.adminAlertEmails.join(", ")} onChange={(e) => set({ adminAlertEmails: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} /></F>
            </div>
          )} />
        </CardContent></Card></TabsContent>
        <TabsContent value="security" className="mt-4"><Card><CardHeader><CardTitle className="text-base">Security configuration</CardTitle></CardHeader><CardContent>
          <SectionForm section="security" initial={s.security} render={(v, set) => (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <F label="Session lifetime (minutes)"><Input type="number" min={15} value={v.sessionTimeoutMinutes} onChange={(e) => set({ sessionTimeoutMinutes: Number(e.target.value) })} /></F>
              <F label="Admin idle timeout (minutes)"><Input type="number" min={5} max={60} value={v.idleTimeoutMinutes} onChange={(e) => set({ idleTimeoutMinutes: Number(e.target.value) })} /></F>
              <F label="Minimum password length"><Input type="number" min={10} value={v.passwordMinLength} onChange={(e) => set({ passwordMinLength: Number(e.target.value) })} /></F>
              <F label="Max failed login attempts before lockout"><Input type="number" min={3} value={v.maxLoginAttempts} onChange={(e) => set({ maxLoginAttempts: Number(e.target.value) })} /></F>
              <label className="flex items-center gap-2 text-sm"><Switch checked disabled /> MFA required for administrators (always on)</label>
              <label className="flex items-center gap-2 text-sm"><Switch checked={v.mfaRequiredForSellers} onCheckedChange={(c) => set({ mfaRequiredForSellers: c })} /> Require MFA for seller accounts</label>
              <label className="flex items-center gap-2 text-sm"><Switch checked={v.mfaRequiredForBuyers} onCheckedChange={(c) => set({ mfaRequiredForBuyers: c })} /> Require MFA for buyer accounts</label>
              <F label="Admin IP allowlist (CIDR, comma separated; empty = any)" hint="Make sure your current IP is included before saving."><Input value={v.ipAllowlist.join(", ")} onChange={(e) => set({ ipAllowlist: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} /></F>
            </div>
          )} />
        </CardContent></Card></TabsContent>
        <TabsContent value="api" className="mt-4 space-y-4">
          <Card><CardHeader><CardTitle className="text-base">API configuration</CardTitle></CardHeader><CardContent>
            <SectionForm section="api" initial={s.api} render={(v, set) => (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <F label="Rate limit (requests / minute / key)"><Input type="number" min={10} value={v.rateLimitPerMinute} onChange={(e) => set({ rateLimitPerMinute: Number(e.target.value) })} /></F>
                  <F label="Webhook delivery retries"><Input type="number" min={0} max={20} value={v.webhookRetries} onChange={(e) => set({ webhookRetries: Number(e.target.value) })} /></F>
                </div>
                <div className="divide-y rounded-lg border">
                  {v.gateways.map((g, i) => (
                    <div key={g.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                      <span className="flex-1 font-medium">{g.name} <span className="font-mono text-xs font-normal text-muted-foreground">{g.merchantIdMasked}</span></span>
                      <Select value={g.mode} onValueChange={(m) => set({ gateways: v.gateways.map((x, j) => (j === i ? { ...x, mode: m as typeof g.mode } : x)) })}><SelectTrigger size="sm" className="w-24"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="test">Test</SelectItem><SelectItem value="live">Live</SelectItem></SelectContent></Select>
                      <Switch aria-label={`Enable ${g.name}`} checked={g.enabled} onCheckedChange={(c) => set({ gateways: v.gateways.map((x, j) => (j === i ? { ...x, enabled: c } : x)) })} />
                      <GatewayCredentials id={g.id} name={g.name} />
                    </div>
                  ))}
                </div>
              </div>
            )} />
          </CardContent></Card>
        </TabsContent>
        <TabsContent value="maintenance" className="mt-4"><Card className={s.maintenance.enabled ? "border-amber-300" : ""}><CardHeader><CardTitle className="flex items-center gap-2 text-base">Maintenance mode {s.maintenance.enabled ? <StatusBadge tone="warning" label="ON" /> : <StatusBadge label="Off" />}</CardTitle><CardDescription className="flex gap-1"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> When enabled, buyer and seller portals show the maintenance message and block all write operations, including checkout.</CardDescription></CardHeader><CardContent>
          <SectionForm section="maintenance" initial={s.maintenance} render={(v, set) => (
            <div className="space-y-4">
              <label className="flex items-center gap-2 text-sm font-medium"><Switch checked={v.enabled} onCheckedChange={(c) => set({ enabled: c })} /> Enable maintenance mode</label>
              <F label="Message shown to users"><Textarea rows={3} value={v.message} onChange={(e) => set({ message: e.target.value })} /></F>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <F label="Expected end"><Input type="datetime-local" value={v.scheduledEnd?.slice(0, 16) ?? ""} onChange={(e) => set({ scheduledEnd: e.target.value ? new Date(e.target.value).toISOString() : undefined })} /></F>
                <label className="flex items-center gap-2 pt-6 text-sm"><Switch checked={v.allowAdmins} onCheckedChange={(c) => set({ allowAdmins: c })} /> Admin console stays available</label>
              </div>
            </div>
          )} />
        </CardContent></Card></TabsContent>
      </Tabs>
    </>
  )
}

export default function SettingsPage() { return <><PageHeader title="Global settings" /><Suspense><Settings /></Suspense></> }
