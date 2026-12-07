import { zodResolver } from "@hookform/resolvers/zod"
import { useForm, type DefaultValues, type FieldValues, type Resolver, type UseFormProps } from "react-hook-form"
import type { z } from "zod"
import type { ApiError } from "@/lib/api/errors"

export function useZodForm<S extends z.ZodType<FieldValues, FieldValues>>(
  schema: S,
  defaultValues?: DefaultValues<z.input<S>>,
  props?: Omit<UseFormProps<z.input<S>, unknown, z.output<S>>, "resolver" | "defaultValues">,
) {
  return useForm<z.input<S>, unknown, z.output<S>>({
    // zodResolver's generics can't follow a generic schema param; types are enforced by z.input/z.output above.
    resolver: zodResolver(schema as never) as unknown as Resolver<z.input<S>, unknown, z.output<S>>,
    defaultValues,
    mode: "onTouched",
    ...props,
  })
}

/** Maps backend field validation errors onto the form. */
export function applyServerErrors(
  err: unknown,
  setError: (name: never, e: { type: string; message: string }) => void,
) {
  const details = (err as ApiError)?.details
  details?.forEach((d) => d.field && setError(d.field as never, { type: "server", message: d.message }))
}
