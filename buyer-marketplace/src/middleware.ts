import { NextResponse, type NextRequest } from "next/server"

/** Routes that require a buyer session. Everything else (marketplace, cart, auth) is public; /cart shows the guest cart. */
const PROTECTED = ["/account", "/checkout", "/pending-approval", "/verify-phone", "/suspended"]

/**
 * Edge guard: redirects visitors without a refresh-token cookie away from protected routes.
 * UX only — the API authorizes every request and decides price visibility/eligibility.
 */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl
  const cookieName = process.env.NEXT_PUBLIC_REFRESH_COOKIE_NAME || "kmp_buyer_rt"
  const needsAuth = PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  if (needsAuth && !req.cookies.has(cookieName)) {
    const url = req.nextUrl.clone()
    url.pathname = "/login"
    url.search = `?next=${encodeURIComponent(pathname + search)}`
    return NextResponse.redirect(url)
  }
  return NextResponse.next()
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
}
