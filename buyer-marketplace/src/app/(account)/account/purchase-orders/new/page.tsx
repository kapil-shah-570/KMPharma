import { PageHeader } from "@/components/common/page-header"
import { POForm } from "@/features/purchase-orders/po-form"

export default function NewPOPage() {
  return <><PageHeader title="New purchase order" description="PO numbers are assigned automatically." /><POForm /></>
}
