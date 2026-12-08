import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { tenantContext } from "@/lib/auth/context";

export default async function CampaignsPage() {
  const { organizationId } = await tenantContext();

  const campaigns = await prisma.campaign.findMany({
    where: {
      brand: {
        organizationId,
      },
    },
    orderBy: {
      createdAt: "desc",
    },
    include: {
      brand: true,
      _count: {
        select: {
          items: true,
        },
      },
    },
  });

  return (
    <>
      <div className="eyebrow">CAMPAIGNS</div>

      <h1>Your saved campaigns.</h1>

      <p style={{ marginBottom: 28 }}>
        Open saved campaign drafts for this workspace. For your next seven days, start from{" "}
        <Link href="/dashboard">This Week</Link> or <Link href="/extras">Create extra</Link>.
      </p>

      {campaigns.length === 0 ? (
        <section className="card">
          <h2>No campaigns yet</h2>
          <p>
            Prepare a week from This Week, create an extra post, or use Create Everything for an advanced campaign
            draft. Finished media also appears in Library after you prepare posts.
          </p>
          <p>
            <Link href="/dashboard">Prepare This Week →</Link>
            {" · "}
            <Link href="/extras">Create extra</Link>
            {" · "}
            <Link href="/create">Create Everything</Link>
            {" · "}
            <Link href="/library">Open Library</Link>
            {" · "}
            <Link href="/brand">Brand Brain</Link>
          </p>
        </section>
      ) : (
        <div
          style={{
            display: "grid",
            gap: 18,
          }}
        >
          {campaigns.map((campaign) => (
            <section className="card" key={campaign.id}>
              <div className="eyebrow">
                {campaign.status.toUpperCase()}
              </div>

              <h2>{campaign.title || "Untitled Campaign"}</h2>

              <p>
                {campaign.brand?.name
                  ? `${campaign.brand.name} · `
                  : ""}
                {campaign._count.items} creative
                {campaign._count.items === 1 ? "" : "s"}
              </p>

              <p style={{ opacity: 0.7 }}>
                Created{" "}
                {campaign.createdAt.toLocaleDateString()}
              </p>

              <a
                href={`/campaigns/${campaign.id}`}
                style={{
                  display: "inline-block",
                  position: "relative",
                  zIndex: 10,
                  pointerEvents: "auto",
                }}
              >
                Open campaign
              </a>
              <p><Link href={`/campaigns/${encodeURIComponent(campaign.id)}#automatic-reels`}>Create reel automatically</Link></p>
            </section>
          ))}
        </div>
      )}
      <p>
        <Link href="/dashboard">← This Week</Link>
        {" · "}
        <Link href="/extras">Create extra</Link>
        {" · "}
        <Link href="/create">Create Everything</Link>
        {" · "}
        <Link href="/library">Library</Link>
        {" · "}
        <Link href="/scheduled">Scheduled &amp; delivery</Link>
        {" · "}
        <Link href="/contact">Contact</Link>
      </p>
    </>
  );
}
