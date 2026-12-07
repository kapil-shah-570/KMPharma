import { AuthGuard } from "./auth-guard"
import { AccountBanners } from "./account-banners"
import { Sidebar } from "./sidebar"
import { Topbar } from "./topbar"

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-background focus:px-3 focus:py-2">
        Skip to content
      </a>
      <div className="app-canvas flex min-h-screen">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar />
          <AccountBanners />
          <main id="main" className="mx-auto w-full max-w-[1600px] flex-1 p-4 sm:p-5 lg:p-8">
            {children}
          </main>
        </div>
      </div>
    </AuthGuard>
  )
}
