import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";

function safeNext(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return null;
  if (raw.startsWith("/login") || raw.startsWith("/signup") || raw.startsWith("/post-login")) return null;
  return raw;
}

export default async function PostLogin({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const session = await auth();
  const userId = (session?.user as any)?.id;
  const params = await searchParams;
  const next = safeNext(params.next);

  if (!userId) {
    redirect("/login");
  }

  const user = await prisma.user.findUnique({
    where: { id: String(userId) },
    select: {
      isSuperAdmin: true,
      memberships: {
        select: {
          organizationId: true,
        },
        take: 1,
      },
    },
  });

  if (!user) {
    redirect("/login");
  }

  if (user.isSuperAdmin) {
    redirect("/api/admin/reset-workspace");
  }

  if (!user.memberships.length) {
    redirect("/onboarding");
  }

  if (next) redirect(next);
  redirect("/dashboard");
}
