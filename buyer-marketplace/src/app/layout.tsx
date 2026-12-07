import type { Metadata } from "next"
import { Inter } from "next/font/google"
import { Providers } from "@/providers"
import "./globals.css"

const inter = Inter({ variable: "--font-sans", subsets: ["latin"] })

export const metadata: Metadata = {
  title: { default: process.env.NEXT_PUBLIC_APP_NAME || "Marketplace", template: `%s · ${process.env.NEXT_PUBLIC_APP_NAME || "Marketplace"}` },
  description: "B2B pharmaceutical wholesale marketplace for licensed buyers",
  robots: { index: true, follow: true },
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
