"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { EmptyState, ErrorState } from "@/components/common/states"
import { cn } from "@/lib/utils"
import { num } from "@/lib/format"
import type { ListParams, Paginated } from "@/types/api"

export interface Column<T> {
  key: string
  header: React.ReactNode
  cell: (row: T) => React.ReactNode
  /** server sort field; enables header sorting */
  sort?: string
  className?: string
  headerClassName?: string
  /** hide below md breakpoint */
  hideOnMobile?: boolean
  align?: "left" | "right" | "center"
}

interface DataTableProps<T extends { id: string }> {
  columns: Column<T>[]
  query: { data?: Paginated<T>; isLoading: boolean; isFetching?: boolean; error: unknown; refetch: () => unknown }
  params?: ListParams
  setParams?: (p: ListParams, o?: { resetPage?: boolean }) => void
  rowHref?: (row: T) => string
  selectable?: boolean
  bulkActions?: (selected: T[], clear: () => void) => React.ReactNode
  empty?: { title: string; description?: string; action?: React.ReactNode }
  className?: string
}

export function DataTable<T extends { id: string }>({
  columns,
  query,
  params,
  setParams,
  rowHref,
  selectable,
  bulkActions,
  empty,
  className,
}: DataTableProps<T>) {
  const router = useRouter()
  const [selected, setSelected] = useState<Record<string, T>>({})
  const rows = query.data?.items ?? []
  const meta = query.data?.meta
  const selectedRows = Object.values(selected)
  const allOnPage = rows.length > 0 && rows.every((r) => selected[r.id])

  // Reset selection when the page/filter changes
  const dataKey = JSON.stringify(params)
  useEffect(() => setSelected({}), [dataKey])

  const sort = params?.sort as string | undefined
  function toggleSort(field: string) {
    if (!setParams) return
    const next = sort === field ? `-${field}` : sort === `-${field}` ? undefined : field
    setParams({ sort: next })
  }

  const align = (a?: Column<T>["align"]) => (a === "right" ? "text-right" : a === "center" ? "text-center" : "")

  return (
    <div className={cn("overflow-hidden rounded-xl border bg-card", className)}>
      {selectable && selectedRows.length > 0 && bulkActions && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-accent/50 px-4 py-2 text-sm">
          <span className="font-medium">{selectedRows.length} selected</span>
          <div className="flex flex-wrap gap-2">{bulkActions(selectedRows, () => setSelected({}))}</div>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setSelected({})}>Clear</Button>
        </div>
      )}
      <div className={cn("relative overflow-x-auto", query.isFetching && !query.isLoading && "opacity-70 transition-opacity")}>
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow>
              {selectable && (
                <TableHead className="w-10">
                  <Checkbox
                    aria-label="Select all on page"
                    checked={allOnPage}
                    onCheckedChange={(c) =>
                      setSelected(c ? Object.fromEntries(rows.map((r) => [r.id, r])) : {})
                    }
                  />
                </TableHead>
              )}
              {columns.map((col) => (
                <TableHead
                  key={col.key}
                  className={cn("whitespace-nowrap text-xs font-semibold uppercase tracking-wide text-muted-foreground", col.hideOnMobile && "hidden md:table-cell", align(col.align), col.headerClassName)}
                  aria-sort={col.sort && sort?.replace("-", "") === col.sort ? (sort.startsWith("-") ? "descending" : "ascending") : undefined}
                >
                  {col.sort && setParams ? (
                    <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => toggleSort(col.sort!)}>
                      {col.header}
                      {sort === col.sort ? <ArrowUp className="size-3" /> : sort === `-${col.sort}` ? <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-40" />}
                    </button>
                  ) : (
                    col.header
                  )}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 8 }).map((_, i) => (
                <TableRow key={i}>
                  {selectable && <TableCell><Skeleton className="size-4" /></TableCell>}
                  {columns.map((c) => (
                    <TableCell key={c.key} className={cn(c.hideOnMobile && "hidden md:table-cell")}><Skeleton className="h-4 w-full max-w-40" /></TableCell>
                  ))}
                </TableRow>
              ))}
            {!query.isLoading && !!query.error && (
              <TableRow>
                <TableCell colSpan={columns.length + (selectable ? 1 : 0)}>
                  <ErrorState error={query.error} onRetry={() => query.refetch()} />
                </TableCell>
              </TableRow>
            )}
            {!query.isLoading && !query.error && rows.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columns.length + (selectable ? 1 : 0)}>
                  <EmptyState title={empty?.title ?? "No records found"} description={empty?.description ?? (params?.search ? "Try adjusting your search or filters." : undefined)} action={empty?.action} />
                </TableCell>
              </TableRow>
            )}
            {!query.isLoading &&
              !query.error &&
              rows.map((row) => (
                <TableRow
                  key={row.id}
                  data-state={selected[row.id] ? "selected" : undefined}
                  className={cn(rowHref && "cursor-pointer")}
                  onClick={(e) => {
                    if (!rowHref) return
                    const target = e.target as HTMLElement
                    // Clicks inside portaled dialogs/menus bubble through React to the row; ignore anything not in this row's DOM.
                    if (!(e.currentTarget as HTMLElement).contains(target)) return
                    if (target.closest("button,a,input,[role=checkbox],[role=menuitem],[data-no-row-click]")) return
                    router.push(rowHref(row))
                  }}
                >
                  {selectable && (
                    <TableCell>
                      <Checkbox
                        aria-label="Select row"
                        checked={!!selected[row.id]}
                        onCheckedChange={(c) =>
                          setSelected((s) => {
                            const n = { ...s }
                            if (c) n[row.id] = row
                            else delete n[row.id]
                            return n
                          })
                        }
                      />
                    </TableCell>
                  )}
                  {columns.map((col) => (
                    <TableCell key={col.key} className={cn(col.hideOnMobile && "hidden md:table-cell", align(col.align), col.className)}>
                      {col.cell(row)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
          </TableBody>
        </Table>
      </div>
      {meta && setParams && meta.total > 0 && <Pagination meta={meta} onChange={setParams} />}
    </div>
  )
}

function Pagination({ meta, onChange }: { meta: NonNullable<Paginated<unknown>["meta"]>; onChange: (p: ListParams, o?: { resetPage?: boolean }) => void }) {
  const { page, limit, total, totalPages } = meta
  const from = (page - 1) * limit + 1
  const to = Math.min(page * limit, total)
  const go = (p: number) => onChange({ page: p }, { resetPage: false })
  return (
    <div className="flex flex-col items-center justify-between gap-3 border-t px-4 py-3 text-sm sm:flex-row">
      <p className="text-muted-foreground">
        Showing <span className="font-medium text-foreground">{num(from)}–{num(to)}</span> of <span className="font-medium text-foreground">{num(total)}</span>
      </p>
      <div className="flex items-center gap-2">
        <Select value={String(limit)} onValueChange={(v) => onChange({ limit: Number(v) })}>
          <SelectTrigger size="sm" className="w-[110px]" aria-label="Rows per page"><SelectValue /></SelectTrigger>
          <SelectContent>
            {[10, 20, 50, 100].map((n) => <SelectItem key={n} value={String(n)}>{n} / page</SelectItem>)}
          </SelectContent>
        </Select>
        <Button variant="outline" size="icon" className="size-8" disabled={page <= 1} onClick={() => go(1)} aria-label="First page"><ChevronsLeft /></Button>
        <Button variant="outline" size="icon" className="size-8" disabled={page <= 1} onClick={() => go(page - 1)} aria-label="Previous page"><ChevronLeft /></Button>
        <span className="min-w-20 text-center tabular-nums">{page} / {Math.max(totalPages, 1)}</span>
        <Button variant="outline" size="icon" className="size-8" disabled={page >= totalPages} onClick={() => go(page + 1)} aria-label="Next page"><ChevronRight /></Button>
        <Button variant="outline" size="icon" className="size-8" disabled={page >= totalPages} onClick={() => go(totalPages)} aria-label="Last page"><ChevronsRight /></Button>
      </div>
    </div>
  )
}
