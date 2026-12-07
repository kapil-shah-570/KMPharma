"use client"

import { useEffect } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { ErrorState } from "@/components/common/states"

export default function MarketplaceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])
  return (
    <div className="mx-auto max-w-3xl px-4 py-16">
      <ErrorState error={error} onRetry={reset} />
      <div className="mt-4 flex justify-center">
        <Button asChild variant="link"><Link href="/">Back to the marketplace</Link></Button>
      </div>
    </div>
  )
}
