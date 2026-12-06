import { type NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/session-token";

/**
 * Clears a session cookie that no longer counts (the student signed in on another computer, or
 * the account was deleted) and shows the sign-in page with the reason. Pages can't change cookies
 * while rendering, so lib/auth.ts sends them here.
 */
export function GET(request: NextRequest) {
  const reason = request.nextUrl.searchParams.get("reason") === "elsewhere" ? "elsewhere" : "gone";
  const res = NextResponse.redirect(new URL(`/login?reason=${reason}`, request.url));
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
