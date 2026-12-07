import { SiteChrome } from "@/components/marketplace/site-chrome"
import { AuthGuard } from "./auth-guard"
import { AccountBanners } from "./account-banners"
import { Sidebar } from "./sidebar"
import { Topbar } from "./topbar"

/** Account area: marketplace header on top, account sidebar + content in the middle, marketplace footer below. */
export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <SiteChrome className="app-canvas">
      <AuthGuard>
        <div className="flex w-full flex-1">
          <Sidebar />
          <div className="flex min-w-0 flex-1 flex-col">
            <Topbar />
            <AccountBanners />
            <main id="main" className="mx-auto w-full max-w-[1600px] flex-1 p-4 sm:p-5 lg:p-8">{children}</main>
          </div>
        </div>
      </AuthGuard>
    </SiteChrome>
  )
}
