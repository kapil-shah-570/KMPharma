"use client"

import { useEffect } from "react"
import { Card } from "@/components/ui/card"
import { ErrorState } from "@/components/common/states"

export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])
  return <Card><ErrorState error={error} onRetry={reset} /></Card>
}
