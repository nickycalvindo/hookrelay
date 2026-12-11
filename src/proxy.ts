import { type NextRequest, NextResponse } from "next/server";
import {
  sanitizeRedirectPath,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/server/auth/session";

const PUBLIC_EXACT_PATHS = new Set(["/login", "/api/health"]);
const PUBLIC_PREFIXES = ["/api/ingest/", "/api/auth/"];

export function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT_PATHS.has(pathname)) {
    return true;
  }
  return PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const sessionSecret = process.env["SESSION_SECRET"] ?? "";
  const cookieValue = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = verifySessionToken(cookieValue, sessionSecret);

  if (pathname === "/login") {
    if (request.method === "GET" && session.valid) {
      const nextParam = sanitizeRedirectPath(
        request.nextUrl.searchParams.get("next"),
      );
      return NextResponse.redirect(new URL(nextParam, request.url));
    }
    return NextResponse.next();
  }

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  if (session.valid) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const loginUrl = new URL("/login", request.url);
  const returnTo = sanitizeRedirectPath(`${pathname}${search}`);
  if (returnTo !== "/") {
    loginUrl.searchParams.set("next", returnTo);
  }
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
