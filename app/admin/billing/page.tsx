import Link from "next/link";
import { redirect } from "next/navigation";
import AdminTabs from "@/components/AdminTabs";
import { superAdminContext } from "@/lib/admin/context";
import { prisma } from "@/lib/prisma";
import { BILLING_REVIEW_TYPE, billingReviewLabels, readBillingReview, stripeReviewUrl } from "@/lib/billing/review";

export const dynamic = "force-dynamic";

export default async function BillingReviews({ searchParams }: { searchParams: Promise<{ completed?: string; organizationId?: string; after?: string; saved?: string }> }) {
  try { await superAdminContext(); }
  catch (error) { redirect(error instanceof Error && error.message === "UNAUTHENTICATED" ? "/login" : "/dashboard"); }
  const query = await searchParams, completed = query.completed === "1";
  const organizationId = (query.organizationId || "").slice(0, 200);
  const after = (query.after || "").slice(0, 300);
  const jobs = await prisma.job.findMany({
    where: { type: BILLING_REVIEW_TYPE, status: completed ? "succeeded" : "pending", ...(organizationId ? { organizationId } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 51, ...(after ? { cursor: { id: after }, skip: 1 } : {}),
  });
  const visible = jobs.slice(0, 50);
  const organizations = await prisma.organization.findMany({ where: { id: { in: [...new Set(visible.map(job => job.organizationId))] } }, select: { id: true, name: true } });
  const suffix = `organizationId=${encodeURIComponent(organizationId)}${completed ? "&completed=1" : ""}`;
  return <>
    <AdminTabs active="billing" />
    <div className="eyebrow">MASTER ADMIN</div><h1>Billing review</h1>
    <p>Review failed payments, refunds, disputes, fraud warnings and unsupported subscription prices in Stripe. Saved content and credits are preserved; these notices do not issue refunds or cancel plans automatically.</p>
    {query.saved === "1" && <p role="status">Review recorded. No Stripe payment, plan or credit balance was changed by this action.</p>}
    <nav aria-label="Billing review status" style={{ display: "flex", gap: 20, marginBottom: 24 }}>
      <Link href={`/admin/billing?organizationId=${encodeURIComponent(organizationId)}`} aria-current={!completed ? "page" : undefined}>Pending</Link>
      <Link href={`/admin/billing?organizationId=${encodeURIComponent(organizationId)}&completed=1`} aria-current={completed ? "page" : undefined}>Reviewed</Link>
      {organizationId && <Link href="/admin/billing">All organizations</Link>}
    </nav>
    {!visible.length && <p>No {completed ? "reviewed" : "pending"} billing notices on this page.</p>}
    {visible.map(job => {
      const review = readBillingReview(job.payload), stripeUrl = review && stripeReviewUrl(review);
      return <article key={job.id} className="card" style={{ marginBottom: 20 }}>
        <h2>{review ? billingReviewLabels[review.kind] : "Billing notice"}</h2>
        <p><Link href={`/admin/organizations/${encodeURIComponent(job.organizationId)}`}>{organizations.find(org => org.id === job.organizationId)?.name || "Organization unavailable"}</Link></p>
        <p>{job.createdAt.toLocaleString("en-US", { timeZone: "UTC" })} UTC · {review ? review.livemode ? "Live mode" : "Sandbox" : "Mode unavailable"}</p>
        {review && <>
          <p>Stripe event: <code>{review.stripeEventId}</code></p>
          {[review.sourceId, review.chargeId, review.paymentIntentId, review.invoiceId, review.subscriptionId].filter((id, i, all) => id && all.indexOf(id) === i).map(id => <p key={id}><code>{id}</code></p>)}
          {!!review.priceIds?.length && <p>Prices requiring review: {review.priceIds.join(", ")}</p>}
          {!!review.quantities?.length && <p>Item quantities: {review.quantities.join(", ")}</p>}
          {review.kind === "unsupported_subscription" && <p>New weekly packs are paused until Stripe has one configured Rumi plan with quantity one. Correct that configuration and replay the event in Stripe; marking this notice reviewed does not restore access.</p>}
          {stripeUrl && <p><a href={stripeUrl} target="_blank" rel="noopener noreferrer">Review in Stripe →</a></p>}
        </>}
        {!completed && <form method="post" action={`/api/admin/billing/reviews/${encodeURIComponent(job.id)}/complete`}>
          <input type="hidden" name="organizationId" value={job.organizationId} />
          <label>Resolution notes<textarea name="note" required maxLength={2000} /></label>
          <label><input type="checkbox" name="reviewedInStripe" value="yes" required /> I reviewed this billing issue and recorded the action taken.</label>
          <button type="submit">Mark reviewed</button>
        </form>}
        {completed && <p>Resolution: {String((job.result as { note?: string } | null)?.note || "Recorded by an administrator")}</p>}
      </article>;
    })}
    {jobs.length > 50 && <Link className="button" href={`/admin/billing?${suffix}&after=${encodeURIComponent(visible[49].id)}`}>More notices →</Link>}
  </>;
}
