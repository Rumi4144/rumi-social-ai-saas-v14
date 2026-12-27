import AdminRequestAlert from "@/components/AdminRequestAlert";
import "./globals.css";
import Link from "next/link";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { tenantContext } from "@/lib/auth/context";
import SignOutButton from "@/components/SignOutButton";
import ScrollToTop from "@/components/ScrollToTop";
import MobileNavigation from "@/components/MobileNavigation";
import ActivityTracker from "@/components/ActivityTracker";
export const metadata = {
  metadataBase: new URL("https://rumisocialai.com"),
  title: {
    default: "Rumi Social AI",
    template: "%s · Rumi Social AI",
  },
  description:
    "Prepare a week of on-brand social posts and reels from your business. Review, approve, then download, schedule, or publish. Try five days with 100 credits. Card required; the selected monthly plan starts after five days unless cancelled.",
  alternates: { canonical: "https://rumisocialai.com" },
  themeColor: "#126b5e",
  appleWebApp: { title: "Rumi Social AI", statusBarStyle: "default" as const },
  verification: { google: "9H39NQhHI8Flq4hi_VYt3bLr_bHOnEld2WFL8VEEfOE" },
  other: { "facebook-domain-verification": "olz8uyktwhldnddoo78kk3szaz5g3d" },
  icons: {
    icon: [
      { url: "/icons/icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    shortcut: "/icons/icon-32.png",
    apple: [{ url: "/icons/icon-180.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://rumisocialai.com",
    siteName: "Rumi Social AI",
    title: "Rumi Social AI — A week of posts, ready when you are",
    description:
      "Strategy, design, reels, and captions for the week ahead—ready for your review before anything goes live.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Rumi Social AI — A week of posts, ready when you are",
    description:
      "Strategy, design, reels, and captions for the week ahead—ready for your review before anything goes live.",
  },
};
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  const userId = (session?.user as any)?.id;

  const currentUser = userId
    ? await prisma.user.findUnique({
        where: { id: String(userId) },
        select: { isSuperAdmin: true },
      })
    : null;

  const isSuperAdmin = currentUser?.isSuperAdmin === true;

  let workspaceName = "";

  if (session?.user) {
    try {
      const ctx = await tenantContext();
      workspaceName = ctx.organization.name;
    } catch {
      workspaceName = "";
    }
  }

  return (
    <html lang="en">
      <body className={session?.user ? "authenticated" : "public-page"}>
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        {userId && <ActivityTracker userId={String(userId)} />}
        {session?.user && (
        <MobileNavigation>
          <div className="logo">
            <img src="/icons/icon-192.png" alt="Rumi Social AI" width={64} height={64} style={{ display: "block", borderRadius: 12, marginBottom: 12 }} />
            RUMI <b>SOCIAL AI</b>
            <small>YOUR WORKSPACE</small>
            {workspaceName && (
              <div
                style={{
                  marginTop: 14,
                  paddingTop: 12,
                  borderTop: "1px solid rgba(255,255,255,.15)",
                }}
              >
                <small
                  style={{
                    display: "block",
                    opacity: 0.55,
                    fontSize: 9,
                    letterSpacing: "0.14em",
                    marginBottom: 4,
                  }}
                >
                  CURRENT WORKSPACE
                </small>
                <Link
                  href="/workspaces"
                  style={{
                    display: "block",
                    fontSize: 14,
                    lineHeight: 1.3,
                    fontWeight: 700,
                    color: "inherit",
                    textDecoration: "none",
                  }}
                >
                  {workspaceName}
                </Link>
              </div>
            )}
          </div>
          <nav aria-label="Main navigation">
            <Link href="/dashboard">This Week</Link>
            <Link href="/video-studio">Video Studio</Link>
            <Link href="/extras">Create extra</Link>
            <Link href="/scheduled">Scheduled &amp; delivery</Link>
            <Link href="/library">Library</Link>
            <Link href="/billing">Plan &amp; credits</Link>
            <Link href="/settings">Settings</Link>
            {isSuperAdmin && <>
              <Link href="/admin">★ Master Admin</Link>
              <Link href="/admin/design-formats">Design Formats</Link>
              <Link href="/admin/annual-plan">Annual Plan</Link>
              <AdminRequestAlert />
              <Link href="/admin/archive">Published Archive</Link>
              <Link href="/create/post">New Post</Link>
              <Link href="/create">Create Everything</Link>
              <Link href="/campaigns">Campaigns</Link>
              <Link href="/studio">Creative Studio</Link>
              <Link href="/ai-test-lab">AI Test Lab</Link>
              <Link href="/ai-test-lab/options">AI Options</Link>
              <Link href="/calendar">Campaign Calendar</Link>
              <Link href="/publishing">Publishing Center</Link>
              <Link href="/analytics">Analytics</Link>
              <Link href="/brand">Brand Brain</Link>
              <Link href="/agency">Agency Mode</Link>
              <Link href="/system">System</Link>
              <Link href="/api/admin/reset-workspace" prefetch={false}>← Return to Admin</Link>
            </>}

            {session?.user && <SignOutButton />}
          </nav>
          <div className="sidefoot">
            <Link href="/contact">Need help? Contact</Link>
          </div>
        </MobileNavigation>
        )}
        <main id="main-content">
          <ScrollToTop />
          {children}
        </main>
        <footer className="site-footer">
          {!session?.user && (
            <div className="site-footer-cta">
              <span>Ready for a week of posts?</span>
              <Link className="button" href="/signup">Start free</Link>
              <Link href="/login">Sign in</Link>
            </div>
          )}
          {session?.user && (
            <div className="site-footer-cta">
              <span>Keep your week moving</span>
              <Link className="button" href="/dashboard">This Week</Link>
            <Link href="/video-studio">Video Studio</Link>
              <Link href="/extras">Create extra</Link>
              <Link href="/library">Library</Link>
              <Link href="/scheduled">Scheduled &amp; delivery</Link>
            </div>
          )}
          <div className="site-footer-links">
            {!session?.user && (
              <>
                <a href="/#how-it-works">How it works</a>
                <a href="/#trial">Free trial</a>
                <a href="/#faq">FAQ</a>
                <a href="/get-started">Get started</a>
                <Link href="/contact">Contact</Link>
              </>
            )}
            {session?.user && (
              <>
                <Link href="/billing">Plan &amp; credits</Link>
                <Link href="/settings">Settings</Link>
                <Link href="/usage">Credit activity</Link>
                <Link href="/team">Team</Link>
                <Link href="/contact">Contact</Link>
              </>
            )}
            <Link href="/privacy">Privacy Policy</Link>
            <Link href="/terms">Terms of Service</Link>
            <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">YouTube Terms of Service</a>
          </div>
        </footer>
      </body>
    </html>
  );
}
