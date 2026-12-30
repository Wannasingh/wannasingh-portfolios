import { NextResponse, type NextRequest } from "next/server";

// PF-15: private pages need a session before any of their code is sent. This only checks
// that the cookie is present; the Rust API verifies it (and the Admin role) on every call.
export function middleware(request: NextRequest) {
  if (request.cookies.has("wsh_session")) return NextResponse.next();
  const login = request.nextUrl.clone();
  login.pathname = "/login";
  login.search = "";
  login.searchParams.set(
    "next",
    request.nextUrl.pathname + request.nextUrl.search,
  );
  return NextResponse.redirect(login);
}

export const config = {
  // /admin/login stays open: it only explains how admins sign in.
  matcher: [
    "/admin",
    "/admin/((?!login$).*)",
    "/account",
    "/account/:path*",
    "/messages",
    "/messages/:path*",
    "/notifications",
  ],
};
