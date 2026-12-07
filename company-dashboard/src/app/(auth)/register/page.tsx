import type { Metadata } from "next"
import { Suspense } from "react"
import { RegisterWizard } from "@/features/auth/register-wizard"

export const metadata: Metadata = { title: "Register your company" }

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterWizard />
    </Suspense>
  )
}
