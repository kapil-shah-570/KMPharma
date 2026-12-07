"use client"

import { TooltipProvider } from "@/components/ui/tooltip"
import { Toaster } from "@/components/ui/sonner"
import { QueryProvider } from "./query-provider"
import { AuthProvider } from "./auth-provider"
import { SocketProvider } from "./socket-provider"
import { StepUpDialog } from "@/components/security/step-up-dialog"

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <QueryProvider>
      <AuthProvider>
        <SocketProvider>
          <TooltipProvider delayDuration={200}>
            {children}
            <Toaster richColors position="top-right" closeButton />
            <StepUpDialog />
          </TooltipProvider>
        </SocketProvider>
      </AuthProvider>
    </QueryProvider>
  )
}
