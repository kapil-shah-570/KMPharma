"use client"

import { keepPreviousData, useMutation, useQuery, useQueryClient, type UseQueryOptions } from "@tanstack/react-query"
import { toast } from "sonner"
import { api } from "./client"
import { errorMessage } from "./errors"
import { qk } from "@/lib/query-keys"
import type { ListParams, Paginated } from "@/types/api"

interface MutationOpts<TData> {
  success?: string | ((data: TData) => string)
  onSuccess?: (data: TData) => void
  /** extra query keys to invalidate */
  invalidate?: string[]
}

function cleanParams(params?: ListParams) {
  if (!params) return undefined
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== "" && v !== "all"))
}

/**
 * Builds standard CRUD hooks against a REST collection, e.g. createResource<Product>("products", "/products").
 * All data is API-driven, with server-side pagination/filtering.
 */
export function createResource<T extends { id: string }, TCreate = Partial<T>, TUpdate = Partial<TCreate>>(
  name: string,
  basePath: string,
) {
  function useList(params?: ListParams, options?: Partial<UseQueryOptions<Paginated<T>>>) {
    const cleaned = cleanParams(params)
    return useQuery({
      queryKey: qk.list(name, cleaned),
      queryFn: () => api.list<T>(basePath, cleaned),
      placeholderData: keepPreviousData,
      ...options,
    })
  }

  function useOne(id?: string, options?: Partial<UseQueryOptions<T>>) {
    return useQuery({
      queryKey: qk.detail(name, id ?? ""),
      queryFn: () => api.get<T>(`${basePath}/${id}`),
      enabled: !!id,
      ...options,
    })
  }

  function useInvalidate() {
    const qc = useQueryClient()
    return (extra: string[] = []) => {
      qc.invalidateQueries({ queryKey: qk.resource(name) })
      extra.forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
    }
  }

  function handle<TData>(opts: MutationOpts<TData> | undefined, invalidate: (e?: string[]) => void) {
    return {
      onSuccess: (data: TData) => {
        invalidate(opts?.invalidate)
        const msg = typeof opts?.success === "function" ? opts.success(data) : opts?.success
        if (msg) toast.success(msg)
        opts?.onSuccess?.(data)
      },
      onError: (err: unknown) => toast.error(errorMessage(err)),
    }
  }

  function useCreate(opts?: MutationOpts<T>) {
    const invalidate = useInvalidate()
    return useMutation({ mutationFn: (body: TCreate) => api.post<T>(basePath, body), ...handle(opts, invalidate) })
  }

  function useUpdate(opts?: MutationOpts<T>) {
    const invalidate = useInvalidate()
    return useMutation({
      mutationFn: ({ id, body }: { id: string; body: TUpdate }) => api.patch<T>(`${basePath}/${id}`, body),
      ...handle(opts, invalidate),
    })
  }

  function useRemove(opts?: MutationOpts<void>) {
    const invalidate = useInvalidate()
    return useMutation({ mutationFn: (id: string) => api.delete(`${basePath}/${id}`), ...handle(opts, invalidate) })
  }

  /** POST to a sub-action, e.g. useAction("confirm") -> POST /orders/:id/confirm */
  function useAction<TBody = unknown, TRes = T>(action: string, opts?: MutationOpts<TRes>) {
    const invalidate = useInvalidate()
    return useMutation({
      mutationFn: ({ id, body }: { id: string; body?: TBody }) => api.post<TRes>(`${basePath}/${id}/${action}`, body ?? {}),
      ...handle(opts, invalidate),
    })
  }

  /** POST to a collection-level action, e.g. /products/bulk-update */
  function useCollectionAction<TBody = unknown, TRes = unknown>(action: string, opts?: MutationOpts<TRes>) {
    const invalidate = useInvalidate()
    return useMutation({
      mutationFn: (body: TBody) => api.post<TRes>(`${basePath}/${action}`, body),
      ...handle(opts, invalidate),
    })
  }

  function exportFile(params?: ListParams, format: "csv" | "xlsx" = "csv") {
    return api.download(`${basePath}/export`, { ...cleanParams(params), format }, `${name}.${format}`)
  }

  return { name, basePath, useList, useOne, useCreate, useUpdate, useRemove, useAction, useCollectionAction, useInvalidate, exportFile }
}

/** Generic GET hook for non-CRUD endpoints (analytics, summaries). */
export function useApiQuery<T>(key: readonly unknown[], url: string, params?: object, options?: Partial<UseQueryOptions<T>>) {
  return useQuery({
    queryKey: [...key, params ?? {}],
    queryFn: () => api.get<T>(url, { params }),
    placeholderData: keepPreviousData,
    ...options,
  })
}

/** Generic mutation hook with toast + invalidation. */
export function useApiMutation<TBody, TRes = unknown>(
  fn: (body: TBody) => Promise<TRes>,
  opts?: { success?: string; invalidate?: string[]; onSuccess?: (data: TRes) => void },
) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: (data) => {
      opts?.invalidate?.forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
      if (opts?.success) toast.success(opts.success)
      opts?.onSuccess?.(data)
    },
    onError: (err) => toast.error(errorMessage(err)),
  })
}
