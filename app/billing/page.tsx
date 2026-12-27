import Link from "next/link";
import { tenantContext } from "@/lib/auth/context";
import { prisma } from "@/lib/prisma";
import { PACKAGE_KEYS, PACKAGE_CATALOG, TRIAL_PACKAGE, configuredPlanPrice, weeklyPackageSpec, costForWeeklyMix } from "@/lib/billing/packages";
import { canManageBilling } from "@/lib/billing/access";
import { readManagedTrialAccess } from "@/lib/billing/trial";
import { canonicalPlan } from "@/lib/billing/packages";
import { trialDate } from "@/components/trial/types";
import BillingAction from "@/components/BillingAction";

const noticeStyle = { margin: "0 0 14px", padding: "12px 14px", borderRadius: 12, background: "#edf7f2", color: "#145a48", fontSize: 14, lineHeight: 1.55 } as const;
const warnStyle = { ...noticeStyle, background: "#fff5df", color: "#75501d" } as const;

export default async function Billing() {
  const ctx = await tenantContext();
  const subscription = await prisma.subscription.findUnique({ where: { organizationId: ctx.organizationId } });
  const trial = await readManagedTrialAccess(ctx.organizationId);
  const managed = trial.managed && !trial.paid;
  const trialCheckoutEnabled = process.env.FIVE_DAY_TRIAL_ENABLED === "true";
  const activate = managed && trial.status === "awaiting_card";
  const selectedPlan = trial.record?.plan ? PACKAGE_CATALOG[canonicalPlan(trial.record.plan)] : null;
  const current = weeklyPackageSpec(subscription?.plan, subscription?.status);
  const allowed = canManageBilling(ctx.role, ctx.isSuperAdmin);
  const hasSubscription = Boolean(subscription?.stripeSubscriptionId && !["canceled", "incomplete_expired"].includes(subscription.status));
  return (
    <div>
      <div className="eyebrow">YOUR WEEK, READY TO REVIEW</div>
      <h1>Plans & Rumi credits</h1>
      <p>
        {managed ? "Activate or manage your five-day card-required trial. You receive 100 one-time credits with daily creation limits; your selected monthly plan starts after five days unless cancelled." : current.oneTime
          ? "Your free trial is one seven-day pack—no automatic subscription. Approve and download anytime, or choose a plan below when you want another week."
          : "Choose your weekly mix. Review each post, download it individually, or approve it for scheduling to your connected accounts."}
      </p>
      <section className="card" style={{ marginBottom: 24 }}>
        <h2>
          {managed ? "Five-day trial" : current.label} · {subscription?.credits ?? 0} credits available
        </h2>
        <p>
          {managed ? activate ? "Choose a monthly plan below, review its renewal price and confirm your card in Stripe Checkout. Your trial and credits start only after activation is confirmed." : "Open your trial guide for today’s creation and remaining scheduling allowance. Saved files remain available." : current.oneTime
            ? "Your trial includes one seven-day pack. Approve and download this week anytime. Choose a plan below when you want another week—saved posts stay available."
            : `Up to ${current.weeklyPosts} posts each week across this workspace’s brands.`}{" "}
          Images, reels and AI videos each count as one post.
        </p>
        <p>
          <Link href={managed ? "/trial" : "/dashboard"}>{managed ? "Open trial guide →" : "Open This Week →"}</Link>
          {" · "}
          <Link href="/library">Library</Link>
          {" · "}
          <Link href="/extras">Create extra</Link>
          {" · "}
          <Link href="/usage">Credit activity</Link>
        </p>
        {activate && !trialCheckoutEnabled && <p style={warnStyle} role="status">Trial activation is being prepared. No card will be charged here. Your account and saved files remain available; contact support if you need help.</p>}
        {managed && trial.expiresAt && <p>Trial ends: <time dateTime={trial.expiresAt}>{trialDate(trial.expiresAt)}</time>. {selectedPlan && trial.status === "active" ? <>Your {selectedPlan.label} plan then renews at ${selectedPlan.priceUsd}/month in USD before applicable tax unless cancelled.</> : "Check your subscription status and cancellation details below."}</p>}
        {managed && !["active","awaiting_card"].includes(trial.status) && <p role="status">Trial status: {trial.status}. New trial creation is unavailable; your saved files stay accessible.</p>}
        {subscription?.stripeCustomerId && <BillingAction portal disabled={!allowed}>{managed ? "Manage or cancel trial renewal" : "Manage subscription"}</BillingAction>}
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
      <div className="plans">
        <section className="card">
          <h2>{managed || !current.oneTime ? "Five-day trial" : "Your legacy trial"}</h2>
          <div className="price">{managed || !current.oneTime ? <>$0<small> for five days</small></> : "Free legacy trial"}</div>
          <p>{TRIAL_PACKAGE.monthlyCredits} one-time credits · two included presenter choices</p>
          {managed || !current.oneTime ? <><p>Day 1: image post · Day 2: image post · Day 3: photo-motion reel · Day 4: five-second AI video · Day 5: talking presenter.</p><p>One new creation per trial day; 83 credits for all five samples. Up to three scheduled posts. Card required; the selected monthly plan starts automatically after five days unless cancelled.</p><p>Own-presenter uploads are available after paid Business or Agency activation.</p></> : <><p>Your account keeps its existing trial with one seven-day pack. Saved posts stay available and no automatic subscription is added by this page.</p></>}

        </section>
        {PACKAGE_KEYS.map((key) => {
          const pack = PACKAGE_CATALOG[key];
          const configured = Boolean(process.env.STRIPE_SECRET_KEY?.trim() && process.env.STRIPE_WEBHOOK_SECRET?.trim() && configuredPlanPrice(key)?.trim());
          const checkoutReady = configured && (!activate || trialCheckoutEnabled);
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
              <p>{pack.presenterOptions} presenter choices on the paid plan</p>
              {pack.presenterUploads && <p>Upload your own presenter photo after paid activation</p>}
              <p>{costForWeeklyMix(pack.mix)} credits for the suggested complete weekly pack.</p>
              <BillingAction plan={key} portal={hasSubscription} trial={activate && !hasSubscription} monthlyPriceUsd={pack.priceUsd} planLabel={pack.label} disabled={!allowed || (!hasSubscription && !checkoutReady)}>
                {hasSubscription ? "Manage subscription" : checkoutReady ? activate ? `Start five-day trial · ${pack.label}` : `Choose ${pack.label}` : "Not available yet"}
              </BillingAction>
            </section>
          );
        })}
      </div>
      <section className="card" style={{ marginTop: 24 }}>
        <h2>What your credits cover</h2>
        <p>Cancel renewal in Billing using Manage subscription, then confirm in Stripe’s customer portal. Cancel before the trial ends to avoid the first subscription charge. Paid access continues until the end of its billing period after cancellation. Saved files remain available.</p>
        <p>Paid subscription charges are non-refundable under our standard policy, except where required by applicable law. We may review exceptional requests internally; discretionary refunds are not guaranteed. <Link href="/terms">Full subscription and refund terms</Link>.</p>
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
