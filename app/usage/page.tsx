import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { studioPageContext } from "@/lib/studio/page-context";
import StudioRecovery from "@/components/StudioRecovery";
import { weeklyPackageSpec, weeklyMixQuote, WEEKLY_CREDIT_COST } from "@/lib/billing/packages";
import styles from "@/components/account.module.css";

export const dynamic = "force-dynamic";

const REASON_LABELS: Record<string, string> = {
  weekly_pack_preparation: "Prepared your week",
  weekly_motion_reel: "Finished a motion reel",
  weekly_motion_reel_refund: "Refunded a motion reel",
  product_reel: "Prepared an AI video",
  video_scene: "Generated a video scene",
  video_scene_refund: "Refunded a video scene",
  presenter_video: "Prepared a presenter video",
  reel_scene_photo: "Prepared a reel scene photo",
  reel_scene_photo_refund: "Refunded a reel scene photo",
  extra_ad: "Prepared an extra post",
  extra_reel: "Prepared an extra reel",
  extra_presenter: "Prepared an extra presenter",
  extra_presenter_refund: "Refunded a presenter",
  monthly_plan_grant: "Monthly plan credits",
  credit_topup: "Credit top-up",
  admin_balance_adjustment: "Balance adjustment",
};

function reasonLabel(reason: string) {
  return REASON_LABELS[reason] || reason.replace(/_/g, " ");
}

function planStatusLabel(status: string | undefined, oneTime: boolean) {
  if (!status) return "No credit plan configured";
  if (oneTime || status === "trialing") return "Free trial";
  if (status === "active") return "Active";
  if (status === "past_due") return "Past due";
  if (status === "canceled" || status === "incomplete_expired") return "Canceled";
  return status.replace(/_/g, " ");
}

export default async function Usage() {
  const { context: ctx, recovery } = await studioPageContext();
  if (!ctx) return <StudioRecovery recovery={recovery!} />;
  const [subscription, ledger] = await Promise.all([
    prisma.subscription.findUnique({ where: { organizationId: ctx.organizationId } }),
    prisma.creditLedger.findMany({ where: { organizationId: ctx.organizationId }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  const plan = weeklyPackageSpec(subscription?.plan, subscription?.status);
  return (
    <>
      <div className="eyebrow">CREDITS & USAGE</div>
      <div className="pagehead">
        <div>
          <h1>Your Rumi credits</h1>
          <p>Your workspace’s current balance and recent credit activity.</p>
        </div>
      </div>
      <div className="usagehero">
        <div>
          <span>AVAILABLE CREDITS</span>
          <strong>{(subscription?.credits ?? 0).toLocaleString("en-US")}</strong>
          <p>
            {subscription
              ? `${plan.label} · ${planStatusLabel(subscription.status, plan.oneTime)}`
              : "No credit plan configured"}
          </p>
        </div>
      </div>
      {!process.env.STRIPE_SECRET_KEY && (
        <p className={styles.notice} data-tone="warn" role="status">
          Online credit purchases are not available yet. Ask your workspace owner, open{" "}
          <Link href="/billing">Plan &amp; credits</Link>, or{" "}
          <Link href="/contact">contact support</Link> if you need more credits. Your saved posts and Library stay
          available.
        </p>
      )}
      <div className="costgrid">
        {(
          [
            ["Prepare 7 posts", weeklyMixQuote({ images: 7, motionReels: 0, aiVideos: 0 }).preparationCredits],
            ["Finish a photo-motion reel", WEEKLY_CREDIT_COST.motionReelCompletion],
            ["Create 3 moving AI scenes", WEEKLY_CREDIT_COST.aiVideoCompletion],
          ] as const
        ).map(([name, cost]) => (
          <div className="card" key={name}>
            <span className="eyebrow">{name}</span>
            <div className="metric">{cost}</div>
            <p>credits</p>
          </div>
        ))}
      </div>
      <p>
        Preparing a pack and completing its videos are charged separately. You see the complete estimate before starting.
        Downloads and posting saved content use no extra Rumi credits.{" "}
        <Link href="/billing">Compare plans and combinations →</Link>
      </p>
      <h2>Recent usage</h2>
      {ledger.length ? (
        <section className="queue">
          {ledger.map((entry) => (
            <div className="qrow" key={entry.id}>
              <span>{reasonLabel(entry.reason)}</span>
              <time dateTime={entry.createdAt.toISOString()}>
                {entry.createdAt.toLocaleDateString("en-US", { timeZone: "America/New_York" })}
              </time>
              <span>Balance: {entry.balanceAfter}</span>
              <b>
                {entry.delta > 0 ? "+" : ""}
                {entry.delta}
              </b>
            </div>
          ))}
        </section>
      ) : (
        <section className={styles.empty}>
          <h2>No credit activity yet</h2>
          <p>
            Preparing This Week, finishing a reel, or creating an extra post will show up here with the balance after
            each change.
          </p>
          <p className={styles.emptyActions}>
            <Link href="/dashboard">Prepare This Week →</Link>
            <Link href="/extras">Create extra</Link>
            <Link href="/billing">Compare plans</Link>
          </p>
        </section>
      )}
      <p>
        <Link href="/dashboard">← This Week</Link>
        {" · "}
        <Link href="/billing">Plan &amp; credits</Link>
        {" · "}
        <Link href="/library">Library</Link>
        {" · "}
        <Link href="/extras">Create extra</Link>
        {" · "}
        <Link href="/contact">Contact</Link>
      </p>
    </>
  );
}
