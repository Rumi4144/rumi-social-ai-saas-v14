import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/signup", "/login", "/privacy", "/terms", "/forgot-password", "/get-started", "/contact"],
      disallow: [
        "/portal/",
        "/invite/",
        "/verify-email",
        "/reset-password",
        "/onboarding",
        "/dashboard",
        "/admin",
        "/api/",
        "/settings",
        "/studio",
        "/campaigns",
        "/billing",
        "/team",
        "/workspaces",
        "/publishing",
        "/library",
        "/analytics",
        "/brand",
        "/agency",
        "/system",
        "/create",
        "/calendar",
        "/extras",
        "/scheduled",
        "/usage",
        "/post-login",
        "/ai-test-lab",
      ],
    },
    sitemap: "https://rumisocialai.com/sitemap.xml",
  };
}
