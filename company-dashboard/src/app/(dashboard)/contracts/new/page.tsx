import { PageHeader } from "@/components/common/page-header"
import { ContractForm } from "@/features/contracts/contract-form"

export default function NewContractPage() {
  return (
    <>
      <PageHeader title="New contract" description="Saved as a draft. Send it to the buyer for acceptance when ready." />
      <ContractForm />
    </>
  )
}
