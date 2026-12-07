"use client"

import { useState } from "react"
import { Pill, Syringe, Wind } from "lucide-react"
import { cn } from "@/lib/utils"
import { SmartImage } from "@/components/common/smart-image"

const TINTS = ["from-sky-100 to-cyan-50 text-sky-700", "from-indigo-100 to-sky-50 text-indigo-700", "from-emerald-100 to-teal-50 text-emerald-700", "from-amber-100 to-orange-50 text-amber-700", "from-rose-100 to-pink-50 text-rose-700", "from-violet-100 to-fuchsia-50 text-violet-700"]
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)

/**
 * Product photo with a designed fallback: when a listing has no image (or it fails to load) we show a tinted
 * "pack" tile with the brand initials and dosage-form icon instead of an empty box.
 */
export function ProductImage({ src, name, form, className, imgClassName, eager }: {
  src?: string
  name: string
  form?: string
  className?: string
  imgClassName?: string
  eager?: boolean
}) {
  const [failed, setFailed] = useState(false)
  if (src && !failed)
    return (
      <SmartImage src={src} alt={name} priority={eager} sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 300px" onError={() => setFailed(true)} className={cn("size-full object-contain", imgClassName, className)} />
    )
  const Icon = /inject|vial/i.test(form ?? "") ? Syringe : /inhal/i.test(form ?? "") ? Wind : Pill
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase()
  return (
    <div role="img" aria-label={name} className={cn("flex size-full items-center justify-center bg-gradient-to-br", TINTS[hash(name) % TINTS.length], className)}>
      <div className="flex aspect-[4/5] w-[42%] min-w-14 flex-col items-center justify-center gap-1 rounded-xl bg-white/85 shadow-[var(--shadow-raised)] ring-1 ring-black/5 dark:bg-card/80">
        <Icon className="size-[28%]" />
        <span className="text-[clamp(0.7rem,2.2vw,1rem)] font-bold tracking-tight">{initials}</span>
      </div>
    </div>
  )
}
