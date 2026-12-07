"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback, useMemo } from "react"
import type { ListParams } from "@/types/api"

/**
 * Keeps table state (page, limit, search, sort, filters) in the URL so
 * views are shareable/bookmarkable and the server does filtering.
 */
export function useListParams(defaults: ListParams = {}) {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()

  const params = useMemo<ListParams>(() => {
    const out: ListParams = { page: 1, limit: 20, ...defaults }
    sp.forEach((v, k) => {
      if (k === "page" || k === "limit") {
        const n = Number(v)
        if (Number.isFinite(n) && n > 0) out[k] = Math.floor(n)
      } else out[k] = v
    })
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp])

  const setParams = useCallback(
    (patch: ListParams, opts: { resetPage?: boolean } = { resetPage: true }) => {
      const next = new URLSearchParams(sp.toString())
      Object.entries(patch).forEach(([k, v]) => {
        // An explicit "all" must survive in the URL when the key has a default, otherwise the default would re-apply.
        if (v === "all" && defaults[k] !== undefined && defaults[k] !== "all") next.set(k, "all")
        else if (v === undefined || v === "" || v === null || v === "all") next.delete(k)
        else next.set(k, String(v))
      })
      if (opts.resetPage && !("page" in patch)) next.delete("page")
      router.replace(`${pathname}?${next.toString()}`, { scroll: false })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sp, router, pathname],
  )

  return { params, setParams }
}
