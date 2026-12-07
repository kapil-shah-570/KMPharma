"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Info, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { QueryBoundary, FormSkeleton } from "@/components/common/states"
import { StarRating } from "@/components/shared/star-rating"
import { orders } from "@/features/orders/api"
import { reviews } from "@/features/reviews/api"

const ASPECTS = [
  { key: "delivery", label: "Delivery timeliness" },
  { key: "packaging", label: "Packaging & cold chain handling" },
  { key: "communication", label: "Communication & responsiveness" },
  { key: "accuracy", label: "Order accuracy (items, batches, documents)" },
] as const

function NewReview() {
  const orderId = useSearchParams().get("orderId") ?? ""
  const router = useRouter()
  const q = orders.useOne(orderId)
  const [r, setR] = useState({ overall: 0, delivery: 0, packaging: 0, communication: 0, accuracy: 0 })
  const [comment, setComment] = useState("")
  const create = reviews.useCreate({ success: "Thanks! Your review is in moderation.", invalidate: ["orders"], onSuccess: () => router.push("/account/reviews") })
  const valid = Object.values(r).every((v) => v > 0) && comment.length <= 2000

  return (
    <QueryBoundary skeleton={<FormSkeleton />} query={q}>
      {(o) => (
        <Card className="mx-auto max-w-2xl">
          <CardHeader><CardTitle>Review {o.supplier.name}</CardTitle><p className="text-sm text-muted-foreground">Order {o.number}</p></CardHeader>
          <CardContent className="space-y-5">
            <div className="flex gap-2 rounded-lg bg-accent/40 p-3 text-xs text-muted-foreground"><Info className="mt-0.5 size-4 shrink-0" /> Rate the commercial experience with this supplier. Reviews are not a substitute for regulatory product quality assessment — report suspected quality defects, counterfeit or adverse events through a <Link href={`/account/orders/${o.id}`} className="text-primary underline">dispute</Link> so compliance can investigate.</div>
            <div className="space-y-2"><Label>Overall</Label><StarRating value={r.overall} onChange={(v) => setR((x) => ({ ...x, overall: v }))} label="Overall rating" /></div>
            {ASPECTS.map((a) => <div key={a.key} className="flex flex-wrap items-center justify-between gap-2"><Label>{a.label}</Label><StarRating value={r[a.key]} onChange={(v) => setR((x) => ({ ...x, [a.key]: v }))} label={a.label} /></div>)}
            <div className="space-y-2"><Label htmlFor="rc">Comments (optional)</Label><Textarea id="rc" rows={4} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Factual feedback about delivery, communication and documentation. Don't include personal or patient information." /></div>
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => router.back()}>Cancel</Button><Button disabled={!valid || create.isPending} onClick={() => create.mutate({ orderId, ratings: r, comment: comment.trim() || undefined })}>{create.isPending && <Loader2 className="animate-spin" />} Submit review</Button></div>
          </CardContent>
        </Card>
      )}
    </QueryBoundary>
  )
}

export default function NewReviewPage() { return <><PageHeader title="Write a review" /><Suspense><NewReview /></Suspense></> }
