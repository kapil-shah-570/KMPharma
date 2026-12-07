import Link from "next/link"
import { Search, SearchX } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SiteChrome } from "@/components/marketplace/site-chrome"

export default function NotFound() {
  return (
    <SiteChrome className="app-canvas">
      <main id="main" className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-20 text-center">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-brand-50 text-highlight ring-1 ring-brand-100 dark:bg-accent dark:ring-border"><SearchX className="size-6" /></span>
        <p className="text-sm font-semibold text-highlight">Error 404</p>
        <h1 className="text-2xl font-semibold sm:text-3xl">Page not found</h1>
        <p className="max-w-md text-sm text-muted-foreground">The page you&apos;re looking for doesn&apos;t exist or you don&apos;t have access to it.</p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <Button asChild><Link href="/">Go to marketplace</Link></Button>
          <Button asChild variant="outline"><Link href="/search"><Search /> Browse products</Link></Button>
        </div>
      </main>
    </SiteChrome>
  )
}
