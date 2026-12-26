import Link from "next/link";
import { tenantContext } from "@/lib/auth/context";
import { prisma } from "@/lib/prisma";
import NewPost from "./NewPost";

export default async function NewPostPage() {
  const workspace = await tenantContext();
  const scope = { organizationId: workspace.organizationId };
  const [brands, accounts] = await Promise.all([
    prisma.brand.findMany({ where: scope, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.socialConnection.findMany({
      where: { ...scope, status: "connected", provider: { in: ["facebook", "instagram", "youtube", "tiktok", "google_business"] } },
      select: { id: true, provider: true, accountName: true },
      orderBy: [{ provider: "asc" }, { accountName: "asc" }],
    }),
  ]);

  return <main className="container">
    <div className="eyebrow">CREATE</div>
    <h1>New post.</h1>
    <p>
      For your next seven days, start from <Link href="/dashboard">This Week</Link> or{" "}
      <Link href="/extras">Create extra</Link>. Use this page for a one-off post to a connected account.
    </p>
    {workspace.role === "viewer" ? (
      <p>
        Your access is read-only. Ask your workspace owner to publish, or review posts from{" "}
        <Link href="/dashboard">This Week</Link>.
      </p>
    ) : !brands.length ? (
      <p>
        <Link href="/brand">Set up Brand Brain</Link> to create a post, or prepare the week from{" "}
        <Link href="/dashboard">This Week</Link>.
      </p>
    ) : !accounts.length ? (
      <p>
        <Link href="/settings">Connect a social account</Link> to publish a post, or{" "}
        <Link href="/dashboard">download from This Week</Link> and post yourself.
      </p>
    ) : (
      <NewPost key={workspace.organizationId} brands={brands} accounts={accounts} />
    )}
    <p>
      <Link href="/dashboard">← This Week</Link>
      {" · "}
      <Link href="/extras">Create extra</Link>
      {" · "}
      <Link href="/scheduled">Scheduled &amp; delivery</Link>
      {" · "}
      <Link href="/settings">Settings</Link>
    </p>
  </main>;
}
