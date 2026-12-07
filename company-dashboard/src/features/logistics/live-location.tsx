"use client"

import { useEffect, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Loader2, LocateFixed, Radio, Send, Square } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { TrackingMap } from "@/components/shared/tracking-map"
import { api } from "@/lib/api/client"
import { errorMessage } from "@/lib/api/errors"
import { ago, dateTime } from "@/lib/format"
import type { Shipment } from "@/types/domain"

const TRACKABLE = ["picked", "in_transit", "out_for_delivery", "failed"]
const MIN_INTERVAL_MS = 30_000 // live sharing sends at most one position every 30 s

type Body = { lat?: number; lng?: number; label?: string; eta?: string }

/**
 * Seller / driver side of live tracking: send a place name + ETA, send the device's GPS position once, or keep
 * sharing it while this page is open. Every update is pushed instantly to the buyer's tracking page.
 */
export function LiveLocation({ s }: { s: Shipment }) {
  const qc = useQueryClient()
  const [label, setLabel] = useState("")
  const [eta, setEta] = useState("")
  const [busy, setBusy] = useState(false)
  const [live, setLive] = useState(false)
  const [lastSent, setLastSent] = useState<Date | null>(null)
  const watchId = useRef<number | null>(null)
  const lastPing = useRef(0)
  const trackable = TRACKABLE.includes(s.status)

  async function send(body: Body, quiet = false) {
    try {
      await api.post(`/company/shipments/${s.id}/location`, body)
      setLastSent(new Date())
      qc.invalidateQueries({ queryKey: ["shipments"] })
      if (!quiet) toast.success("Location shared with the buyer")
      return true
    } catch (e) {
      toast.error(errorMessage(e))
      return false
    }
  }

  async function submitManual() {
    setBusy(true)
    const ok = await send({ label: label.trim() || undefined, eta: eta ? new Date(eta).toISOString() : undefined })
    if (ok) { setLabel(""); setEta("") }
    setBusy(false)
  }

  function sendGpsOnce() {
    if (!navigator.geolocation) return toast.error("This device cannot share its location")
    setBusy(true)
    navigator.geolocation.getCurrentPosition(
      async (p) => { await send({ lat: p.coords.latitude, lng: p.coords.longitude, label: label.trim() || undefined }); setBusy(false) },
      (e) => { toast.error(e.code === e.PERMISSION_DENIED ? "Location permission was denied" : "Could not get the current position"); setBusy(false) },
      { enableHighAccuracy: true, timeout: 15_000 },
    )
  }

  function stopLive() {
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current)
    watchId.current = null
    setLive(false)
  }

  function startLive() {
    if (!navigator.geolocation) return toast.error("This device cannot share its location")
    lastPing.current = 0
    watchId.current = navigator.geolocation.watchPosition(
      (p) => {
        if (Date.now() - lastPing.current < MIN_INTERVAL_MS) return
        lastPing.current = Date.now()
        void send({ lat: p.coords.latitude, lng: p.coords.longitude }, true)
      },
      (e) => { toast.error(e.code === e.PERMISSION_DENIED ? "Location permission was denied" : "Live location stopped"); stopLive() },
      { enableHighAccuracy: true, maximumAge: 10_000 },
    )
    setLive(true)
  }

  // Stop sharing when leaving the page or when the shipment is no longer in transit.
  useEffect(() => () => { if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current) }, [])
  useEffect(() => { if (!trackable && live) stopLive() }, [trackable, live])

  const cur = s.currentLocation
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2 text-base">Live location {live && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"><Radio className="size-3 animate-pulse" /> Sharing</span>}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <TrackingMap lat={cur?.lat} lng={cur?.lng} label={cur?.label} />
        <p className="text-sm text-muted-foreground">
          {cur ? <>{cur.label ? <b className="text-foreground">{cur.label}</b> : "GPS position"} · {ago(cur.at)}</> : "No location shared yet."}
          {s.eta && <> · ETA <b className="text-foreground">{dateTime(s.eta)}</b></>}
          {lastSent && <> · last sent {ago(lastSent.toISOString())}</>}
        </p>
        {trackable ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="ll-label">Current place</Label><Input id="ll-label" placeholder="e.g. Kalanki, Kathmandu" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={200} /></div>
              <div className="space-y-2"><Label htmlFor="ll-eta">Expected delivery</Label><Input id="ll-eta" type="datetime-local" value={eta} onChange={(e) => setEta(e.target.value)} /></div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy || (!label.trim() && !eta)} onClick={submitManual}>{busy ? <Loader2 className="animate-spin" /> : <Send />} Share update</Button>
              <Button variant="outline" disabled={busy || live} onClick={sendGpsOnce}><LocateFixed /> Send my GPS position</Button>
              {live
                ? <Button variant="destructive" onClick={stopLive}><Square /> Stop live sharing</Button>
                : <Button variant="outline" onClick={startLive}><Radio /> Share live while this page is open</Button>}
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Location can be shared once the shipment is picked up, and until it is delivered.</p>
        )}
      </CardContent>
    </Card>
  )
}
