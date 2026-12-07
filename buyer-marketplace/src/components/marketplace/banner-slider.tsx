"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ArrowRight, ChevronLeft, ChevronRight, ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { SmartImage } from "@/components/common/smart-image"
import { api } from "@/lib/api/client"
import { cn } from "@/lib/utils"
import type { HomeBanner } from "@/types/domain"

const INTERVAL_MS = 5000
const HEIGHT = "h-44 sm:h-60 lg:h-[320px]" // a banner strip, not a full-screen hero

/** Shown when no marketing banner is live, so the strip never collapses. */
const FALLBACK: HomeBanner = { id: "default", title: "Wholesale medicines from verified suppliers", subtitle: "One cart for every licensed manufacturer and distributor.", ctaLabel: "Browse products", linkUrl: "/search" }

/** Counts a view once per browser session per banner (fire-and-forget). */
function track(id: string, event: "view" | "click") {
  if (id === FALLBACK.id) return
  if (event === "view") {
    const key = `kmp-banner-view:${id}`
    if (sessionStorage.getItem(key)) return
    sessionStorage.setItem(key, "1")
  }
  void api.post(`/marketplace/banners/${id}/${event}`).catch(() => undefined)
}

const isSafeLink = (u?: string) => !!u && ((u.startsWith("/") && !u.startsWith("//")) || u.startsWith("https://"))

function SlideLink({ b, children, className }: { b: HomeBanner; children: React.ReactNode; className?: string }) {
  if (!isSafeLink(b.linkUrl)) return <div className={className}>{children}</div>
  const onClick = () => track(b.id, "click")
  return b.linkUrl!.startsWith("/")
    ? <Link href={b.linkUrl!} className={className} onClick={onClick}>{children}</Link>
    : <a href={b.linkUrl} target="_blank" rel="noopener noreferrer" className={className} onClick={onClick}>{children}</a>
}

/**
 * Marketing banner slider managed from the admin portal (Promotions → Banners).
 * Auto-advances every 5 s; pauses on hover/focus, while the tab is hidden, and never auto-plays for users who prefer
 * reduced motion. Arrows, dots, keyboard (←/→) and swipe navigation.
 */
export function BannerSlider({ banners, loading }: { banners?: HomeBanner[]; loading?: boolean }) {
  const slides = banners?.length ? banners : [FALLBACK]
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const touchX = useRef<number | null>(null)
  const count = slides.length
  const go = useCallback((i: number) => setIndex(((i % count) + count) % count), [count])

  useEffect(() => { if (index >= count) setIndex(0) }, [count, index])
  useEffect(() => { if (!loading && slides[index]) track(slides[index].id, "view") }, [index, loading, slides])

  useEffect(() => {
    if (count < 2 || paused || loading) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const t = setInterval(() => { if (!document.hidden) setIndex((i) => (i + 1) % count) }, INTERVAL_MS)
    return () => clearInterval(t)
  }, [count, paused, loading])

  if (loading) return <Skeleton className={cn("w-full rounded-2xl", HEIGHT)} />

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Offers and announcements"
      className={cn("group relative w-full overflow-hidden rounded-2xl bg-muted shadow-[var(--shadow-card)]", HEIGHT)}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      onKeyDown={(e) => { if (e.key === "ArrowLeft") go(index - 1); if (e.key === "ArrowRight") go(index + 1) }}
      onTouchStart={(e) => { touchX.current = e.touches[0].clientX }}
      onTouchEnd={(e) => {
        if (touchX.current == null) return
        const dx = e.changedTouches[0].clientX - touchX.current
        if (Math.abs(dx) > 40) go(index + (dx < 0 ? 1 : -1))
        touchX.current = null
      }}
    >
      <div className="flex h-full transition-transform duration-700 ease-out motion-reduce:transition-none" style={{ transform: `translateX(-${index * 100}%)` }}>
        {slides.map((b, i) => (
          <div key={b.id} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${count}`} aria-hidden={i !== index} className="relative h-full w-full shrink-0">
            <SlideLink b={b} className="block h-full w-full" >
              {b.imageUrl
                ? <SmartImage src={b.imageUrl} alt="" width={1600} height={400} sizes="(max-width: 1280px) 100vw, 1280px" priority={i === 0} className="absolute inset-0 size-full object-cover" />
                : <div aria-hidden className="brand-gradient absolute inset-0" />}
              {/* Legible copy over any image */}
              <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-black/65 via-black/30 to-transparent" />
              <div className="relative flex h-full max-w-xl flex-col justify-center gap-2 px-6 text-white sm:gap-3 sm:px-10">
                {!b.imageUrl && <p className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-medium ring-1 ring-white/25"><ShieldCheck className="size-3.5" /> License-verified marketplace</p>}
                <h2 className="text-balance text-xl font-semibold leading-tight sm:text-3xl">{b.title}</h2>
                {b.subtitle && <p className="line-clamp-2 text-sm text-white/85 sm:text-base">{b.subtitle}</p>}
                {isSafeLink(b.linkUrl) && <span className="mt-1 inline-flex w-fit"><Button asChild size="sm" variant="secondary" tabIndex={-1}><span>{b.ctaLabel || "Learn more"} <ArrowRight /></span></Button></span>}
              </div>
            </SlideLink>
          </div>
        ))}
      </div>

      {count > 1 && (
        <>
          <Button type="button" size="icon" variant="secondary" aria-label="Previous slide" className="absolute left-3 top-1/2 size-8 -translate-y-1/2 rounded-full opacity-0 shadow transition-opacity group-hover:opacity-90 focus-visible:opacity-100" onClick={() => go(index - 1)}><ChevronLeft /></Button>
          <Button type="button" size="icon" variant="secondary" aria-label="Next slide" className="absolute right-3 top-1/2 size-8 -translate-y-1/2 rounded-full opacity-0 shadow transition-opacity group-hover:opacity-90 focus-visible:opacity-100" onClick={() => go(index + 1)}><ChevronRight /></Button>
          <div className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5" role="tablist" aria-label="Choose slide">
            {slides.map((b, i) => (
              <button key={b.id} type="button" role="tab" aria-selected={i === index} aria-label={`Go to slide ${i + 1}: ${b.title}`} onClick={() => go(i)} className={cn("h-1.5 rounded-full bg-white/60 transition-all hover:bg-white", i === index ? "w-6 bg-white" : "w-1.5")} />
            ))}
          </div>
        </>
      )}
    </section>
  )
}
