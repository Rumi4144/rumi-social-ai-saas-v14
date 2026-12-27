import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { tenantContext } from "@/lib/auth/context";

export const metadata = {
  title: "Get started",
  description:
    "Explore a five-day card-required trial with 100 credits and daily creation unlocks. Your selected monthly plan starts after the trial unless cancelled.",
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
        <p>Verify your email, choose a monthly plan and confirm your card. No subscription charge for five days; your selected plan then starts automatically unless cancelled.</p>
        <ol className="signup-next">
          <li>100 one-time credits with one creation per trial day for five days</li>
          <li>Two image posts, a photo-motion reel, a five-second AI video and a talking presenter unlock across five days</li>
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
