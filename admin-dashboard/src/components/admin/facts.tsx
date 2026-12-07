import { cn } from "@/lib/utils"

export function Facts({ items, cols = 3, className }: { items: [string, React.ReactNode][]; cols?: 2 | 3 | 4; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-1 gap-4 text-sm", cols === 2 && "sm:grid-cols-2", cols === 3 && "sm:grid-cols-3", cols === 4 && "sm:grid-cols-2 lg:grid-cols-4", className)}>
      {items.map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium break-words">{v ?? "—"}</dd></div>)}
    </dl>
  )
}
