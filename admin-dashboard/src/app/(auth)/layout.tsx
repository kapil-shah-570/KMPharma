import { ShieldCheck } from "lucide-react"

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const appName = process.env.NEXT_PUBLIC_APP_NAME || "Marketplace Admin"
  return (
    <div className="brand-gradient relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-10">
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.06] [background-image:linear-gradient(white_1px,transparent_1px),linear-gradient(90deg,white_1px,transparent_1px)] [background-size:32px_32px]" />
      <div aria-hidden className="pointer-events-none absolute -top-40 right-0 size-[28rem] rounded-full bg-brand-300/25 blur-3xl" />
      <div className="relative mb-6 flex items-center gap-2 text-white">
        <span className="flex size-10 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25"><ShieldCheck className="size-5" /></span>
        <span className="text-lg font-semibold">{appName}</span>
      </div>
      <div className="relative w-full max-w-md rounded-2xl border border-white/10 bg-card p-6 shadow-[0_24px_60px_-12px_rgb(0_0_0/0.45)] sm:p-8">{children}</div>
      <p className="relative mt-6 max-w-md text-center text-xs text-brand-100/80">Restricted system. Access is limited to authorized marketplace administrators. All activity is logged and monitored.</p>
    </div>
  )
}
