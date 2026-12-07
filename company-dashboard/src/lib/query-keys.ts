export const qk = {
  me: ["auth", "me"] as const,
  resource: (name: string) => [name] as const,
  list: (name: string, params?: object) => [name, "list", params ?? {}] as const,
  detail: (name: string, id: string) => [name, "detail", id] as const,
  custom: (name: string, ...rest: unknown[]) => [name, ...rest] as const,
}
