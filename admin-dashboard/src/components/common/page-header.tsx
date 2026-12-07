import { cn } from "@/lib/utils"

/**
 * Page title block. `eyebrow` (small label above the title) and `icon` are optional and
 * backwards-compatible with every existing usage (title / description / actions).
 */
export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  icon: Icon,
  className,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
  eyebrow?: React.ReactNode
  icon?: React.ComponentType<{ className?: string }>
  className?: string
}) {
  return (
    <header className={cn("mb-6 flex flex-col gap-4 border-b border-border/70 pb-5 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="flex min-w-0 items-start gap-3">
        {Icon && (
          <span className="mt-0.5 hidden size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-highlight ring-1 ring-inset ring-brand-100 sm:flex dark:bg-accent dark:ring-border">
            <Icon className="size-5" />
          </span>
        )}
        <div className="min-w-0">
          {eyebrow && <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-highlight">{eyebrow}</p>}
          <h1 className="text-balance text-2xl font-semibold tracking-tight text-foreground sm:text-[1.65rem]">{title}</h1>
          {description && <p className="mt-1.5 max-w-3xl text-pretty text-sm leading-relaxed text-muted-foreground">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 sm:justify-end">{actions}</div>}
    </header>
  )
}
