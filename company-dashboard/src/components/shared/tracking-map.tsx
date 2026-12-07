"use client"

/**
 * Map of the package's latest position (OpenStreetMap embed: no API key, no extra dependency).
 * Re-centres whenever a new position arrives.
 */
export function TrackingMap({ lat, lng, label, className }: { lat?: number | null; lng?: number | null; label?: string | null; className?: string }) {
  if (lat == null || lng == null) {
    return (
      <div className={`flex items-center justify-center rounded-lg border border-dashed bg-muted/30 p-6 text-center text-sm text-muted-foreground ${className ?? ""}`}>
        {label ? <>Last reported at <b className="ml-1 text-foreground">{label}</b></> : "The map appears once the courier shares the package's location."}
      </div>
    )
  }
  const d = 0.02 // ~2 km around the package
  const bbox = [lng - d, lat - d, lng + d, lat + d].map((n) => n.toFixed(5)).join("%2C")
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat.toFixed(5)}%2C${lng.toFixed(5)}`
  return (
    <div className={`overflow-hidden rounded-lg border ${className ?? ""}`}>
      <iframe key={src} title={label ? `Package near ${label}` : "Package location"} src={src} className="h-72 w-full" loading="lazy" referrerPolicy="no-referrer" />
      <a className="block border-t px-3 py-1.5 text-xs text-muted-foreground hover:underline" href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=15/${lat}/${lng}`} target="_blank" rel="noreferrer">Open larger map</a>
    </div>
  )
}
