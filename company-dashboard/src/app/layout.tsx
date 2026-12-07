import type { Metadata } from "next"
import { Inter } from "next/font/google"
import { Providers } from "@/providers"
import "./globals.css"

const inter = Inter({ variable: "--font-sans", subsets: ["latin"] })

export const metadata: Metadata = {
  title: { default: process.env.NEXT_PUBLIC_APP_NAME || "Company Portal", template: `%s · ${process.env.NEXT_PUBLIC_APP_NAME || "Company Portal"}` },
  description: "Pharmaceutical company dashboard for the B2B marketplace",
  robots: { index: false, follow: false },
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} font-sans antialiased`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
