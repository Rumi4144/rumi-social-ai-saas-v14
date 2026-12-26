import { studioPageContext } from "@/lib/studio/page-context";
import StudioRecovery from "@/components/StudioRecovery";
import { prisma } from "@/lib/prisma";
import Studio from "./Studio";

export default async function Page() {
  const { context, recovery } = await studioPageContext();
  if (!context) return <StudioRecovery recovery={recovery!} />;
  if (context.role === "viewer")
    return <p>Ask a workspace editor to create a video.</p>;
  const brands = await prisma.brand.findMany({
    where: { organizationId: context.organizationId },
    select: {
      id: true,
      name: true,
      websiteUrl: true,
      primaryColor: true,
      products: {
        select: { id: true, name: true, description: true },
        orderBy: { createdAt: "desc" },
        take: 100,
      },
    },
    orderBy: { name: "asc" },
  });
  return brands.length ? (
    <Studio brands={brands} />
  ) : (
    <a href="/brand">Set up a business before opening Video Studio</a>
  );
}
