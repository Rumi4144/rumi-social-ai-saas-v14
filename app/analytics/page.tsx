import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { studioPageContext } from "@/lib/studio/page-context";
import StudioRecovery from "@/components/StudioRecovery";

export const dynamic = "force-dynamic";

export default async function Analytics() {
  const { context: ctx, recovery } = await studioPageContext();
  if (!ctx) return <StudioRecovery recovery={recovery!} />;
  const counts = await Promise.all(
    ["published", "scheduled", "failed"].map(status =>
      prisma.publishJob.count({ where: { organizationId: ctx.organizationId, status } }),
    ),
  );
  const total = counts.reduce((sum, value) => sum + value, 0);
  return (
    <>
      <div className="eyebrow">WORKSPACE ACTIVITY</div>
      <h1>Your publishing activity.</h1>
      <p>Counts from this workspace’s delivery records—approve and post from This Week or Scheduled &amp; delivery.</p>
      <div className="grid">
        {["Published", "Scheduled", "Failed"].map((name, i) => (
          <div className="card" key={name}>
            <span className="eyebrow">{name}</span>
            <div className="metric">{counts[i]}</div>
          </div>
        ))}
      </div>
      {!total ? (
        <p>
          No publishing activity yet.{" "}
          <Link href="/dashboard">Review This Week</Link>
          {" · "}
          <Link href="/scheduled">Open Scheduled &amp; delivery</Link>
          {" · "}
          <Link href="/library">Browse Library</Link>
          {" · "}
          <Link href="/settings">Connect accounts</Link>
        </p>
      ) : (
        <p>
          Social reach, engagement and click reporting are not connected yet.{" "}
          <Link href="/scheduled">Check delivery status →</Link>
          {" · "}
          <Link href="/library">Browse Library</Link>
          {" · "}
          <Link href="/contact">Contact</Link> if you need reporting sooner.
        </p>
      )}
      <p>
        <Link href="/dashboard">← This Week</Link>
        {" · "}
        <Link href="/library">Library</Link>
        {" · "}
        <Link href="/scheduled">Scheduled &amp; delivery</Link>
        {" · "}
        <Link href="/publishing">Publishing</Link>
        {" · "}
        <Link href="/contact">Contact</Link>
      </p>
    </>
  );
}
