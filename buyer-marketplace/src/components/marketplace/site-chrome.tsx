import { MarketplaceHeader } from "./header"
import { MarketplaceFooter } from "./footer"
import { CartDrawer } from "./cart-drawer"

/** The marketplace header + footer used on every page of the buyer site (marketplace, account, sign-in, 404). */
export function SiteChrome({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`flex min-h-screen flex-col bg-background ${className}`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-background focus:px-3 focus:py-2">Skip to content</a>
      <MarketplaceHeader />
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      <MarketplaceFooter />
      <CartDrawer />
    </div>
  )
}
