import { SiteChrome } from "@/components/marketplace/site-chrome"

export default function MarketplaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <SiteChrome>
      <main id="main" className="flex-1">{children}</main>
    </SiteChrome>
  )
}
