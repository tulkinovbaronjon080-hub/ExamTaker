import { type NextRequest, NextResponse } from "next/server";
import { homeFor, SESSION_COOKIE, verifySession } from "@/lib/session-token";

/**
 * Optimistic routing only: sends signed-out visitors to /login and signed-in
 * users away from /login. Real authorisation happens in each page and action.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const session = await verifySession(request.cookies.get(SESSION_COOKIE)?.value);

  if (pathname === "/login") {
    return session ? NextResponse.redirect(new URL(homeFor(session.role), request.url)) : NextResponse.next();
  }
  if (!session) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  if (pathname === "/") {
    return NextResponse.redirect(new URL(homeFor(session.role), request.url));
  }
  if (pathname.startsWith("/admin") && session.role === "student") {
    return NextResponse.redirect(new URL("/student", request.url));
  }
  return NextResponse.next();
}

// /api routes are left out on purpose: they check auth themselves, and running proxy
// on them would cap upload bodies at 10 MB (proxyClientMaxBodySize).
export const config = {
  matcher: ["/", "/login", "/admin/:path*", "/student/:path*", "/exam/:path*", "/account/:path*"],
};
