import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { planFromPrice } from "@/lib/billing/packages";
import type { BillingAction } from "./events";
import type { BillingReview } from "./review";

export const idOf = (value: string | { id: string } | null | undefined) => typeof value === "string" ? value : value?.id;

export async function subscriptionAction(stripe: Stripe, subscriptionId: string): Promise<BillingAction> {
  // Always retrieve current state; a late failure must not revoke a recovered plan.
  const remote = await stripe.subscriptions.retrieve(subscriptionId);
  const customerId = idOf(remote.customer);
  if (!customerId) throw new Error("Subscription has no billing customer");
  const exact = await prisma.subscription.findMany({ where: { stripeSubscriptionId: remote.id }, take: 2 });
  if (exact.length > 1) throw new Error("Ambiguous billing subscription");
  let local: typeof exact[number] | null = exact[0] || null;
  if (!local) {
    const matches = await prisma.subscription.findMany({ where: { stripeCustomerId: customerId }, take: 2 });
    if (matches.length > 1) throw new Error("Ambiguous billing customer");
    local = matches[0] || null;
  }
  // First checkout can arrive before the subscription ID is saved. Only use
  // server-set metadata after requiring the already-stored customer to match.
  if (!local && remote.metadata.organizationId) local = await prisma.subscription.findUnique({ where: { organizationId: remote.metadata.organizationId } });
  if (!local || local.stripeCustomerId !== customerId) throw new Error("Unknown billing workspace");
  const prices = remote.items.data.map(item => item.price.id);
  const plan = prices.length === 1 && remote.items.data[0].quantity === 1 ? planFromPrice(prices[0]) : null;
  const action: BillingAction = { organizationId: local.organizationId, customerId, subscriptionId: remote.id, status: remote.status, ...(plan ? { plan } : {}) };
  if (!plan && !["canceled", "incomplete_expired"].includes(remote.status)) {
    // A changed/unconfigured Stripe price must not inherit the old paid limits.
    // Keep this event retryable so corrected price configuration can recover it.
    action.status = "billing_review";
    action.retryable = true;
    action.reviews = [{ kind: "unsupported_subscription", subscriptionId: remote.id, priceIds: prices, quantities: remote.items.data.map(item => item.quantity ?? 0), stripeStatus: remote.status }];
  }
  return action;
}

export async function invoiceAction(stripe: Stripe, invoiceId: string, paid: boolean): Promise<BillingAction | null> {
  // The webhook destination may use a newer API shape than the pinned SDK.
  const invoice = await stripe.invoices.retrieve(invoiceId);
  const subscriptionId = idOf(invoice.subscription);
  if (!subscriptionId) return null;
  const action = await subscriptionAction(stripe, subscriptionId);
  if (idOf(invoice.customer) !== action.customerId) throw new Error("Invoice billing customer mismatch");
  if (!paid) {
    action.reviews = [...(action.reviews || []), { kind: "payment_failed", invoiceId, subscriptionId }];
  } else if (!action.retryable && ["subscription_create", "subscription_cycle"].includes(invoice.billing_reason || "")) {
    const recurringLine = invoice.lines.data.find(line => line.type === "subscription" && !line.proration);
    const plan = recurringLine?.price?.id ? planFromPrice(recurringLine.price.id) : null;
    if (!plan || !invoice.id) throw new Error("Configure this subscription price before granting credits");
    action.grant = { source: "subscription", reference: `invoice:${invoice.id}`, plan };
  }
  return action;
}

export async function riskAction(stripe: Stripe, type: string, object: { id: string; charge?: string | { id: string } | null; payment_intent?: string | { id: string } | null }): Promise<BillingAction | null> {
  const kind: BillingReview["kind"] = type === "charge.refunded" ? "refund" : type === "charge.dispute.created" ? "dispute" : "fraud_warning";
  let chargeId = type === "charge.refunded" ? object.id : idOf(object.charge);
  if (!chargeId && idOf(object.payment_intent)) {
    const payment = await stripe.paymentIntents.retrieve(idOf(object.payment_intent)!);
    chargeId = idOf(payment.latest_charge);
  }
  if (!chargeId) return null; // A signal with no associated charge is not a subscription charge.
  // On the pinned pre-Basil API, Charge.invoice -> Invoice.subscription is the
  // authoritative path. Retrieve even charge.refunded to normalize event shape.
  const charge = await stripe.charges.retrieve(chargeId);
  const invoiceId = idOf(charge.invoice), paymentIntentId = idOf(charge.payment_intent);
  const review: BillingReview = { kind, chargeId, sourceId: object.id, ...(invoiceId ? { invoiceId } : {}), ...(paymentIntentId ? { paymentIntentId } : {}) };
  if (invoiceId) {
    const invoice = await stripe.invoices.retrieve(invoiceId);
    const subscriptionId = idOf(invoice.subscription);
    if (subscriptionId) {
      const action = await subscriptionAction(stripe, subscriptionId);
      if (idOf(charge.customer) !== action.customerId || idOf(invoice.customer) !== action.customerId) throw new Error("Risk event billing customer mismatch");
      return { ...action, reviews: [...(action.reviews || []), { ...review, subscriptionId }] };
    }
  }
  // One-time top-ups have no invoice. Resolve their Checkout Session and the
  // recorded purchase before considering metadata (for a webhook-arrival race).
  if (!paymentIntentId) return null;
  let after: string | undefined;
  while (true) {
    const page = await stripe.checkout.sessions.list({ payment_intent: paymentIntentId, limit: 100, ...(after ? { starting_after: after } : {}) });
    for (const session of page.data) {
      if (session.mode !== "payment" || session.payment_status !== "paid") continue;
      const grants = await prisma.creditGrant.findMany({ where: { externalRef: `checkout:${session.id}` }, take: 2, select: { organizationId: true } });
      if (grants.length > 1) throw new Error("Ambiguous credit purchase");
      let organizationId = grants[0]?.organizationId;
      if (!organizationId) {
        const ledgers = await prisma.creditLedger.findMany({ where: { referenceId: { in: [session.id, `checkout:${session.id}`] }, reason: "credit_topup", delta: { gt: 0 } }, take: 2, select: { organizationId: true } });
        if (ledgers.length > 1) throw new Error("Ambiguous legacy credit purchase");
        organizationId = ledgers[0]?.organizationId;
      }
      if (!organizationId && session.client_reference_id && session.client_reference_id === session.metadata?.organizationId) organizationId = session.client_reference_id;
      if (!organizationId) continue;
      const local = await prisma.subscription.findUnique({ where: { organizationId } });
      const customerId = idOf(charge.customer);
      if (!local || (customerId && local.stripeCustomerId !== customerId)) throw new Error("Unknown credit-purchase workspace");
      return { organizationId, ...(customerId ? { customerId } : {}), reviews: [review] };
    }
    if (!page.has_more) return null;
    after = page.data.at(-1)?.id;
    if (!after) throw new Error("Incomplete risk-event checkout pagination");
  }
}
