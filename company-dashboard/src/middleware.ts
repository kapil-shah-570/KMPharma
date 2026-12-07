import { NextResponse, type NextRequest } from "next/server"

const PUBLIC_PATHS = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/two-factor",
  "/accept-invite",
]

/**
 * Edge guard: redirects visitors with no refresh-token cookie away from protected routes.
 * This is a UX convenience only — every API call is authorized by the backend.
 */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl
  const cookieName = process.env.NEXT_PUBLIC_REFRESH_COOKIE_NAME || "kmp_seller_rt"
  const hasSession = req.cookies.has(cookieName)
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))

  if (!isPublic && !hasSession) {
    const url = req.nextUrl.clone()
    url.pathname = "/login"
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`
    return NextResponse.redirect(url)
  }
  return NextResponse.next()
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
}
