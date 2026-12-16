import { auth } from "@/auth";
import { NextResponse } from "next/server";

const protectedRoutes = [
  "/dashboard",
  "/scheduled",
  "/extras",
  "/video-studio",
  "/create",
  "/campaigns",
  "/studio",
  "/ai-test-lab",
  "/calendar",
  "/publishing",
  "/library",
  "/analytics",
  "/brand",
  "/billing",
  "/usage",
  "/agency",
  "/settings",
  "/onboarding",
  "/team",
  "/workspaces",
];

function safeCallbackPath(pathname: string) {
  return pathname.startsWith("/") && !pathname.startsWith("//") ? pathname : "/post-login";
}

export default auth((req) => {
  const { pathname } = req.nextUrl;

  const isProtected = protectedRoutes.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );

  if (isProtected && !req.auth?.user) {
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("callbackUrl", safeCallbackPath(pathname));
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
});

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/scheduled/:path*",
    "/extras/:path*",
    "/video-studio/:path*",
    "/create/:path*",
    "/campaigns/:path*",
    "/studio/:path*",
    "/ai-test-lab/:path*",
    "/calendar/:path*",
    "/publishing/:path*",
    "/library/:path*",
    "/analytics/:path*",
    "/brand/:path*",
    "/billing/:path*",
    "/usage/:path*",
    "/agency/:path*",
    "/settings/:path*",
    "/onboarding/:path*",
    "/team/:path*",
    "/workspaces/:path*",
  ],
};
