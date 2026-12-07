import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState } from "@/components/common/states"
import { cn } from "@/lib/utils"

export function ChartCard({
  title, description, action, loading, empty, children, className, height = 280,
}: {
  title: string
  description?: string
  action?: React.ReactNode
  loading?: boolean
  empty?: boolean
  children: React.ReactNode
  className?: string
  height?: number
}) {
  return (
    <Card className={cn("gap-4", className)}>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
        {action && <CardAction>{action}</CardAction>}
      </CardHeader>
      <CardContent>
        {loading ? <Skeleton style={{ height }} /> : empty ? <div style={{ height }} className="flex items-center"><EmptyState title="No data for this period" className="w-full" /></div> : <div style={{ height }}>{children}</div>}
      </CardContent>
    </Card>
  )
}

export const CHART_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"]

export const tooltipStyle = {
  contentStyle: { borderRadius: 8, border: "1px solid var(--border)", background: "var(--popover)", fontSize: 12 },
  labelStyle: { fontWeight: 600 },
}
