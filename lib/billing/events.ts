import { markTrialConvertedInTransaction } from "./trial";
import type { Prisma } from "@prisma/client";
import { grantCreditsInTransaction } from "./grants";
import { PACKAGE_CATALOG, type PaidPackageKey } from "./packages";
import { TOPUPS } from "./plans";
import { BILLING_REVIEW_TYPE, type BillingReview } from "./review";
export type BillingAction = {
  organizationId: string; customerId?: string; subscriptionId?: string;
  plan?: PaidPackageKey; status?: string;
  reviews?: BillingReview[]; retryable?: boolean;
  trialWindow?: {startsAt:string;expiresAt:string;program?:string}; trialProgram?:string; trialInvoice?:boolean; paidInvoiceId?:string;
  grant?: { source: "subscription"; reference: string; plan: PaidPackageKey } | { source: "topup"; reference: string; pack: keyof typeof TOPUPS };
};
export async function applyBillingEvent(tx: Prisma.TransactionClient, event: { id: string; type: string; livemode?: boolean }, action: BillingAction | null) {
  await tx.billingEvent.upsert({ where: { stripeEventId: event.id }, create: { stripeEventId: event.id, type: event.type }, update: {} });
  await tx.$queryRaw`SELECT id FROM "BillingEvent" WHERE "stripeEventId" = ${event.id} FOR UPDATE`;
  const saved = await tx.billingEvent.findUniqueOrThrow({ where: { stripeEventId: event.id } });
  if (saved.processed) return { duplicate: true };
  if (action) {
    await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "organizationId" = ${action.organizationId} FOR UPDATE`;
    const sub = await tx.subscription.findUniqueOrThrow({ where: { organizationId: action.organizationId } });
    if (action.customerId && sub.stripeCustomerId && sub.stripeCustomerId !== action.customerId) throw new Error("BILLING_CUSTOMER_MISMATCH");
    // Do not let delayed events for an old subscription overwrite a replacement.
    const otherSubscription = Boolean(action.subscriptionId && sub.stripeSubscriptionId && sub.stripeSubscriptionId !== action.subscriptionId);
    const ended = (status?: string) => ["canceled", "incomplete_expired"].includes(status || "");
    const staleEndedSubscription = otherSubscription && ended(action.status);
    if (otherSubscription && !ended(sub.status) && !staleEndedSubscription) throw new Error("BILLING_SUBSCRIPTION_MISMATCH");
    if (action.subscriptionId && !staleEndedSubscription) await tx.subscription.update({ where: { organizationId: action.organizationId }, data: { stripeCustomerId: action.customerId, stripeSubscriptionId: action.subscriptionId, plan: action.plan, status: action.status } });
    if (action.grant) {
      const g = action.grant, amount = g.source === "subscription" ? PACKAGE_CATALOG[g.plan].monthlyCredits : TOPUPS[g.pack].credits;
      await grantCreditsInTransaction(tx, action.organizationId, amount, g.reference, g.source);
      if(g.source==="subscription"&&action.paidInvoiceId&&action.subscriptionId&&!staleEndedSubscription)await markTrialConvertedInTransaction(tx,{organizationId:action.organizationId,subscriptionId:action.subscriptionId,invoiceId:action.paidInvoiceId,allowReplacement:true});
    }
    for (const review of action.reviews || []) {
      const id = `billing-review:${event.id}:${review.kind}`;
      const payload = { ...review, stripeEventId: event.id, eventType: event.type, livemode: event.livemode === true };
      const existingReview = await tx.job.findUnique({ where: { id } });
      if (!existingReview) {
        await tx.job.create({ data: { id, organizationId: action.organizationId, type: BILLING_REVIEW_TYPE, status: "pending", payload } });
        await tx.auditLog.create({ data: { organizationId: action.organizationId, action: "billing.review_required", resource: "Job", resourceId: id, metadata: payload } });
      }
    }
  }
  await tx.billingEvent.update({ where: { stripeEventId: event.id }, data: { processed: !action?.retryable, organizationId: action?.organizationId } });
  return { duplicate: false, ...(action?.retryable ? { processed: false } : {}) };
}
