/** Standard envelope returned by the central API. */
export interface ApiSuccess<T> {
  success: true
  data: T
  meta?: PaginationMeta
  message?: string
}

export interface ApiErrorBody {
  success: false
  error: {
    code: string
    message: string
    details?: { field?: string; message: string }[]
  }
}

export interface PaginationMeta {
  page: number
  limit: number
  total: number
  totalPages: number
}

export interface Paginated<T> {
  items: T[]
  meta: PaginationMeta
}

export interface ListParams {
  page?: number
  limit?: number
  search?: string
  sort?: string // e.g. "-createdAt"
  [filter: string]: string | number | boolean | undefined
}

export type ID = string
export type ISODate = string
