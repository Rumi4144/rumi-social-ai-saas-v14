import Link from "next/link";
import { tenantContext } from "@/lib/auth/context";
import { prisma } from "@/lib/prisma";
import { PACKAGE_KEYS, PACKAGE_CATALOG, TRIAL_PACKAGE, configuredPlanPrice, weeklyPackageSpec, costForWeeklyMix } from "@/lib/billing/packages";
import { canManageBilling } from "@/lib/billing/access";
import BillingAction from "@/components/BillingAction";

const noticeStyle = { margin: "0 0 14px", padding: "12px 14px", borderRadius: 12, background: "#edf7f2", color: "#145a48", fontSize: 14, lineHeight: 1.55 } as const;
const warnStyle = { ...noticeStyle, background: "#fff5df", color: "#75501d" } as const;

export default async function Billing() {
  const ctx = await tenantContext();
  const subscription = await prisma.subscription.findUnique({ where: { organizationId: ctx.organizationId } });
  const current = weeklyPackageSpec(subscription?.plan, subscription?.status);
  const allowed = canManageBilling(ctx.role, ctx.isSuperAdmin);
  const hasSubscription = Boolean(subscription?.stripeSubscriptionId && !["canceled", "incomplete_expired"].includes(subscription.status));
  return (
    <div>
      <div className="eyebrow">YOUR WEEK, READY TO REVIEW</div>
      <h1>Plans & Rumi credits</h1>
      <p>
        {current.oneTime
          ? "Your free trial is one seven-day pack—no automatic subscription. Approve and download anytime, or choose a plan below when you want another week."
          : "Choose your weekly mix. Review each post, download it individually, or approve it for scheduling to your connected accounts."}
      </p>
      <section className="card" style={{ marginBottom: 24 }}>
        <h2>
          {current.label} · {subscription?.credits ?? 0} credits available
        </h2>
        <p>
          {current.oneTime
            ? "Your trial includes one seven-day pack. Approve and download this week anytime. Choose a plan below when you want another week—saved posts stay available."
            : `Up to ${current.weeklyPosts} posts each week across this workspace’s brands.`}{" "}
          Images, reels and AI videos each count as one post.
        </p>
        <p>
          <Link href="/dashboard">Open This Week →</Link>
          {" · "}
          <Link href="/library">Library</Link>
          {" · "}
          <Link href="/extras">Create extra</Link>
          {" · "}
          <Link href="/usage">Credit activity</Link>
        </p>
        {subscription?.stripeCustomerId && <BillingAction portal disabled={!allowed}>Manage subscription</BillingAction>}
        {!allowed && (
          <p style={warnStyle} role="status">
            Your workspace owner manages the plan. Ask them if you need a change, or{" "}
            <Link href="/contact">contact support</Link>.
          </p>
        )}
        {subscription?.status === "billing_review" && <p style={warnStyle} role="status">Your subscription needs a billing review before preparing another weekly pack. Your existing credits and saved posts are preserved. <Link href="/contact">Contact support</Link> for help.</p>}
        {(!process.env.STRIPE_SECRET_KEY?.trim() || !process.env.STRIPE_WEBHOOK_SECRET?.trim()) && allowed && (
          <p style={warnStyle} role="status">
            Online checkout is not available yet. <Link href="/contact">Contact support</Link> if you need a plan change.
            Your existing credits and saved posts stay available.
          </p>
        )}
      </section>
      <p>
        Paid plans renew monthly until you cancel renewal. Open Manage subscription
        on this page to cancel; your paid access continues until the end of the
        current billing period. Cancelling does not automatically refund earlier
        payments. <Link href="/terms">Read the subscription terms</Link>.
      </p>
      <div className="plans">
        <section className="card">
          <h2>Trial</h2>
          <div className="price">Free</div>
          <p>{TRIAL_PACKAGE.monthlyCredits} one-time credits</p>
          <p>One seven-day pack: 6 image posts + 1 photo-motion reel, or 7 images.</p>
          <p>Review, download and post individually. No automatic subscription.</p>
          <p>{costForWeeklyMix(TRIAL_PACKAGE.mix)} credits for the complete suggested pack.</p>
        </section>
        {PACKAGE_KEYS.map((key) => {
          const pack = PACKAGE_CATALOG[key];
          const configured = Boolean(process.env.STRIPE_SECRET_KEY?.trim() && process.env.STRIPE_WEBHOOK_SECRET?.trim() && configuredPlanPrice(key)?.trim());
          return (
            <section className="card" key={key}>
              <h2>{pack.label}</h2>
              <div className="price">
                ${pack.priceUsd}
                <small>/month</small>
              </div>
              <p>
                <strong>{pack.weeklyPosts} posts / week</strong>
                <br />
                {pack.monthlyCredits.toLocaleString()} Rumi credits / month
              </p>
              <p>
                {pack.mix.images} image posts + {pack.mix.motionReels} photo-motion{" "}
                {pack.mix.motionReels === 1 ? "reel" : "reels"}
                {pack.mix.aiVideos ? ` + ${pack.mix.aiVideos} AI video` : ""}
              </p>
              <p>
                {pack.brands} {pack.brands === 1 ? "brand" : "brands"} · {pack.socialAccounts} connected accounts
              </p>
              <p>{costForWeeklyMix(pack.mix)} credits for the suggested complete weekly pack.</p>
              <BillingAction plan={key} portal={hasSubscription} disabled={!allowed || (!hasSubscription && !configured)}>
                {hasSubscription ? "Manage subscription" : configured ? `Choose ${pack.label}` : "Not available yet"}
              </BillingAction>
            </section>
          );
        })}
      </div>
      <section className="card" style={{ marginTop: 24 }}>
        <h2>What your credits cover</h2>
        <p>
          A seven-post pack costs 15 credits to prepare. Completing each photo-motion reel adds 4 credits; generating
          three moving AI scenes adds 120 credits. You see the estimate before work begins. Extra generation or
          revisions use additional credits; downloading and posting saved content do not.
        </p>
        <p>
          Photo-motion reels use original product photos where available, or three AI-generated scene photos, with
          movement, music and short captions. AI videos generate new moving scenes from verified product photos. If a
          video option is unavailable, that slot becomes an image post and the estimate is reduced.
        </p>
        <p>
          Weekly allowances cover the whole workspace. Unused weekly post slots do not accumulate. Monthly credits cover
          new work. <Link href="/extras">Create extra</Link> lets you make individual posts, reels and presenters using
          your available credits, separately from the weekly pack allowance. Finished media stays in{" "}
          <Link href="/library">Library</Link>. Your approved content and each customer’s separate history are preserved.
        </p>
        <p>
          Prepare fresh content one week at a time on your monthly plan. Your plan must remain active for new packs;
          existing files stay available. Prices are in USD before any applicable tax.
        </p>
      </section>
      <p>
        <Link href="/dashboard">← This Week</Link>
        {" · "}
        <Link href="/library">Library</Link>
        {" · "}
        <Link href="/usage">Credit activity</Link>
        {" · "}
        <Link href="/extras">Create extra</Link>
        {" · "}
        <Link href="/settings">Settings</Link>
        {" · "}
        <Link href="/contact">Contact</Link>
      </p>
    </div>
  );
}
