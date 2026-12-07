"use client"

import Image, { type ImageProps } from "next/image"
import { env } from "@/lib/env"

/** Origins Next is allowed to optimize (must match images.remotePatterns in next.config.ts). */
const origin = (u?: string) => {
  try { return u ? new URL(u).origin : "" } catch { return "" }
}
const OPTIMIZABLE = new Set(
  [env.apiUrl, process.env.NEXT_PUBLIC_FILES_URL, ...(process.env.NEXT_PUBLIC_IMAGE_HOSTS ?? "").split(",")].map((u) => origin(u?.trim())).filter(Boolean),
)

/**
 * Images from the API / file storage / CDN are served by Next's optimizer: AVIF or WebP (whichever the browser
 * supports), resized per screen via srcset, and cached. Everything is lazy-loaded unless `priority` is set.
 * data:/blob: URLs, signed private links and unknown hosts are served as-is (still lazy), so they never break.
 */
export function SmartImage({ src, alt, width = 400, height = 400, sizes = "(max-width: 768px) 50vw, 400px", priority, ...rest }: Omit<ImageProps, "src"> & { src: string }) {
  const isSigned = /[?&](X-Amz-Signature|sig)=/i.test(src)
  const optimizable = !src.startsWith("data:") && !src.startsWith("blob:") && !isSigned && OPTIMIZABLE.has(origin(src))
  return (
    <Image
      src={src}
      alt={alt}
      width={width}
      height={height}
      sizes={sizes}
      priority={priority}
      loading={priority ? undefined : "lazy"}
      decoding="async"
      unoptimized={!optimizable}
      {...rest}
    />
  )
}
