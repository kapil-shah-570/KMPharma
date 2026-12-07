import { PageHeader } from "@/components/common/page-header"
import { PromotionForm } from "@/features/promotions/promotion-form"

export default function NewPromotionPage() {
  return (
    <>
      <PageHeader title="New promotion" description="Schemes that exceed regulatory discount limits are rejected by the server." />
      <PromotionForm />
    </>
  )
}
