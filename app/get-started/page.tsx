import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { tenantContext } from "@/lib/auth/context";

export const metadata = {
  title: "Get started",
  description:
    "See what you unlock with Rumi Social AI—100 trial credits, approve-before-publish, no card required—then continue to signup.",
};

export default async function GetStartedPage() {
  const session = await auth();
  if (session?.user) {
    try {
      const ctx = await tenantContext();
      const brand = await prisma.brand.findFirst({
        where: { organizationId: ctx.organizationId },
        select: { onboardingCompleted: true },
        orderBy: { createdAt: "desc" },
      });
      if (brand?.onboardingCompleted) redirect("/dashboard");
    } catch {
      // Fall through to onboarding when the workspace context is not ready yet.
    }
    redirect("/onboarding");
  }

  return (
    <div className="loginwrap">
      <div className="loginbox">
        <Link href="/" className="login-brand">
          <img src="/icons/icon-32.png" alt="" width={36} height={36} />
          Rumi Social AI
        </Link>
        <div className="eyebrow">GET STARTED</div>
        <h1>Here&apos;s what you unlock.</h1>
        <p>Start free when you&apos;re ready—no card required.</p>
        <ol className="signup-next">
          <li>100 trial credits for one prepared week of posts</li>
          <li>You approve every post before anything goes live</li>
          <li>Download, schedule, or publish when you&apos;re ready</li>
          <li>Keep finished photos and videos in your Library</li>
        </ol>
        <Link className="button" href="/signup">
          Continue to signup
        </Link>
        <p>
          Already registered? <Link href="/login">Sign in</Link>. Need a hand?{" "}
          <Link href="/contact">Contact</Link>. Or see the <Link href="/#faq">FAQ</Link> /{" "}
          <Link href="/">homepage</Link>.
        </p>
      </div>
    </div>
  );
}
