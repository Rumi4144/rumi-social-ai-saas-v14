export const BILLING_REVIEW_TYPE = "BILLING_REVIEW";
export const BILLING_REVIEW_KINDS = ["payment_failed", "refund", "dispute", "fraud_warning", "unsupported_subscription"] as const;
export type BillingReview = {
  kind: typeof BILLING_REVIEW_KINDS[number];
  invoiceId?: string; chargeId?: string; paymentIntentId?: string; sourceId?: string;
  subscriptionId?: string; priceIds?: string[]; quantities?: number[]; stripeStatus?: string;
};
export type BillingReviewPayload = BillingReview & { stripeEventId: string; eventType: string; livemode: boolean };
export const billingReviewLabels: Record<BillingReview["kind"], string> = {
  payment_failed: "Payment failed", refund: "Charge refunded", dispute: "Payment disputed",
  fraud_warning: "Early fraud warning", unsupported_subscription: "Subscription needs billing configuration",
};
export function readBillingReview(value: unknown): BillingReviewPayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const p = value as Record<string, unknown>;
  if (!BILLING_REVIEW_KINDS.includes(p.kind as BillingReview["kind"]) || typeof p.stripeEventId !== "string" || typeof p.eventType !== "string" || typeof p.livemode !== "boolean") return null;
  const result: BillingReviewPayload = { kind: p.kind as BillingReview["kind"], stripeEventId: p.stripeEventId, eventType: p.eventType, livemode: p.livemode };
  for (const key of ["invoiceId", "chargeId", "paymentIntentId", "sourceId", "subscriptionId", "stripeStatus"] as const) if (typeof p[key] === "string") result[key] = p[key].slice(0, 200);
  if (Array.isArray(p.priceIds)) result.priceIds = p.priceIds.filter((id): id is string => typeof id === "string").slice(0, 20).map(id => id.slice(0, 200));
  if (Array.isArray(p.quantities)) result.quantities = p.quantities.filter((n): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0).slice(0, 20);
  return result;
}
export function stripeReviewUrl(review: BillingReviewPayload) {
  const base = `https://dashboard.stripe.com/${review.livemode ? "" : "test/"}`;
  if (review.sourceId && /^dp_[A-Za-z0-9]+$/.test(review.sourceId)) return `${base}disputes/${encodeURIComponent(review.sourceId)}`;
  const payment = review.paymentIntentId || review.chargeId;
  if (payment && /^(pi|ch)_[A-Za-z0-9]+$/.test(payment)) return `${base}payments/${encodeURIComponent(payment)}`;
  if (review.invoiceId && /^in_[A-Za-z0-9]+$/.test(review.invoiceId)) return `${base}invoices/${encodeURIComponent(review.invoiceId)}`;
  if (review.subscriptionId && /^sub_[A-Za-z0-9]+$/.test(review.subscriptionId)) return `${base}subscriptions/${encodeURIComponent(review.subscriptionId)}`;
  return null;
}
