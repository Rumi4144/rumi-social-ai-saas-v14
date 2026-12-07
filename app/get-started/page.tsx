import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { tenantContext } from "@/lib/auth/context";

export const metadata = {
  title: "Start free",
  robots: { index: false, follow: false },
};

export default async function GetStartedPage() {
  const session = await auth();
  if (!session?.user) redirect("/signup");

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
