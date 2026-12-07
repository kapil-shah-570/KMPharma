import { FormSection } from "@/components/form/form-section"
import { LicenseManager } from "@/components/shared/license-manager"

export default function LicensesSettingsPage() {
  return (
    <FormSection title="Business licenses & certificates" description="Keep licenses current. Expired licenses hide your listings from buyers until renewed documents are verified.">
      <LicenseManager />
    </FormSection>
  )
}
