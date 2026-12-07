import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { tenantContext } from "@/lib/auth/context";

export const metadata = {
  title: "Start free",
  description:
    "Start your free week of posts with Rumi Social AI. Verify your email to unlock 100 trial credits—no card required.",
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
        <div className="eyebrow">START FREE</div>
        <h1>Start your free week of posts.</h1>
        <p>
          Verify your email to unlock 100 trial credits. No card required—and you approve every post before anything goes live.
        </p>
        <Link className="button" href="/signup">
          Continue to signup
        </Link>
        <p>
          Already registered? <Link href="/login">Sign in</Link>. Or{" "}
          <Link href="/">back to the homepage</Link>.
        </p>
      </div>
    </div>
  );
}
