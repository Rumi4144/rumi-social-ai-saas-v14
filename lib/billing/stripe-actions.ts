import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { PACKAGE_CATALOG, PACKAGE_KEYS, planFromPrice, type PaidPackageKey } from "@/lib/billing/packages";
import type { BillingAction } from "./events";
import { TRIAL_PROGRAM } from "./trial";
import type { BillingReview } from "./review";
import { stripeObjectMatchesBillingMode } from "./mode";
import { TRIAL_CHECKOUT_TYPE, TRIAL_TERMS_VERSION, trialCheckoutId } from "./trial-eligibility";

export const idOf = (value: string | { id: string } | null | undefined) => typeof value === "string" ? value : value?.id;

/** Existing trial contracts survive a configured price-ID rotation. This is only
 * a fallback for the exact server-recorded checkout attempt, never a general
 * mapping from customer-controlled metadata or an arbitrary historical price. */
async function historicalTrialPlan(remote: Stripe.Subscription, local: { organizationId: string; stripeCustomerId: string | null; stripeSubscriptionId: string | null }): Promise<PaidPackageKey | null> {
  if (remote.metadata.trial_program !== TRIAL_PROGRAM || remote.metadata.organizationId !== local.organizationId || local.stripeSubscriptionId && local.stripeSubscriptionId !== remote.id) return null;
  const row = await prisma.job.findFirst({ where: { id: trialCheckoutId(local.organizationId), organizationId: local.organizationId, type: TRIAL_CHECKOUT_TYPE } });
  if (!row || row.id !== trialCheckoutId(local.organizationId) || row.organizationId !== local.organizationId || row.type !== TRIAL_CHECKOUT_TYPE) return null;
  const receipt = row.payload as { version?: number; plan?: string; customerId?: string; ownerUserId?: string; acceptedBy?: string; acceptedAt?: string; attemptId?: string; termsVersion?: string; livemode?: boolean; acceptedMonthlyAmountCents?: number; params?: Stripe.Checkout.SessionCreateParams } | null;
  if (!receipt || receipt.version !== 1 || !PACKAGE_KEYS.includes(receipt.plan as PaidPackageKey) || typeof receipt.ownerUserId !== "string" || !receipt.ownerUserId || typeof receipt.acceptedBy !== "string" || !receipt.acceptedBy || typeof receipt.acceptedAt !== "string" || !Number.isFinite(Date.parse(receipt.acceptedAt)) || typeof receipt.attemptId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(receipt.attemptId) || receipt.termsVersion !== TRIAL_TERMS_VERSION || typeof receipt.livemode !== "boolean") return null;
  const plan = receipt.plan as PaidPackageKey, params = receipt.params;
  const metadataMatches = (metadata: Stripe.MetadataParam | null | undefined) => metadata?.trial_program === TRIAL_PROGRAM && metadata.organizationId === local.organizationId && metadata.plan === plan && metadata.trial_user === receipt.ownerUserId && metadata.trial_attempt === receipt.attemptId && metadata.trial_terms === TRIAL_TERMS_VERSION;
  if (!params || params.mode !== "subscription" || params.customer !== receipt.customerId || receipt.customerId !== local.stripeCustomerId || idOf(remote.customer) !== receipt.customerId || params.client_reference_id !== local.organizationId || !metadataMatches(params.metadata) || !metadataMatches(params.subscription_data?.metadata) || !metadataMatches(remote.metadata) || params.subscription_data?.trial_period_days !== 5 || params.payment_method_collection !== "always" || params.line_items?.length !== 1 || params.line_items[0].quantity !== 1) return null;
  const priceId = params.line_items[0].price, items = remote.items;
  if (typeof priceId !== "string" || !priceId || items.has_more || items.data.length !== 1 || items.data[0].quantity !== 1 || receipt.livemode !== remote.livemode || !stripeObjectMatchesBillingMode(remote.livemode) || !Number.isInteger(remote.trial_start) || remote.trial_start! <= 0 || !Number.isInteger(remote.trial_end) || remote.trial_end! - remote.trial_start! !== 5 * 86400) return null;
  const price = items.data[0].price, amount = receipt.acceptedMonthlyAmountCents ?? PACKAGE_CATALOG[plan].priceUsd * 100;
  if (!Number.isSafeInteger(amount) || amount <= 0 || price.id !== priceId || price.livemode !== receipt.livemode || price.type !== "recurring" || price.billing_scheme !== "per_unit" || price.transform_quantity || price.custom_unit_amount || price.currency !== "usd" || price.unit_amount !== amount || price.recurring?.usage_type !== "licensed" || price.recurring.interval !== "month" || price.recurring.interval_count !== 1) return null;
  return plan;
}

async function subscriptionDetails(stripe: Stripe, subscriptionId: string) {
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
  const configuredPlan = prices.length === 1 && remote.items.data[0].quantity === 1 ? planFromPrice(prices[0]) : null;
  const historicalPlan = !configuredPlan ? await historicalTrialPlan(remote, local) : null;
  const plan = configuredPlan || historicalPlan;
  const action: BillingAction = { organizationId: local.organizationId, customerId, subscriptionId: remote.id, status: remote.status, ...(plan ? { plan } : {}) };
  const trialStart=remote.trial_start,trialEnd=remote.trial_end,program=remote.metadata.trial_program;
  if(program)action.trialProgram=program;
  if(typeof trialStart==="number"&&typeof trialEnd==="number"&&Number.isFinite(trialStart)&&Number.isFinite(trialEnd)&&trialStart>0&&trialEnd>trialStart)action.trialWindow={startsAt:new Date(trialStart*1000).toISOString(),expiresAt:new Date(trialEnd*1000).toISOString(),...(program?{program}:{})};
  if (!plan && !["canceled", "incomplete_expired"].includes(remote.status)) {
    // A changed/unconfigured Stripe price must not inherit the old paid limits.
    // Keep this event retryable so corrected price configuration can recover it.
    action.status = "billing_review";
    action.retryable = true;
    action.reviews = [{ kind: "unsupported_subscription", subscriptionId: remote.id, priceIds: prices, quantities: remote.items.data.map(item => item.quantity ?? 0), stripeStatus: remote.status }];
  }
  return { action, remote, historicalPlan };
}

export async function subscriptionAction(stripe: Stripe, subscriptionId: string): Promise<BillingAction> {
  return (await subscriptionDetails(stripe, subscriptionId)).action;
}

export async function invoiceAction(stripe: Stripe, invoiceId: string, paid: boolean): Promise<BillingAction | null> {
  // The webhook destination may use a newer API shape than the pinned SDK.
  const invoice = await stripe.invoices.retrieve(invoiceId);
  const subscriptionId = idOf(invoice.subscription)||idOf((invoice as unknown as {parent?:{subscription_details?:{subscription?:string|{id:string}}}}).parent?.subscription_details?.subscription);
  if (!subscriptionId) return null;
  const { action, remote, historicalPlan } = await subscriptionDetails(stripe, subscriptionId);
  if (idOf(invoice.customer) !== action.customerId) throw new Error("Invoice billing customer mismatch");
  if (!paid) {
    action.reviews = [...(action.reviews || []), { kind: "payment_failed", invoiceId, subscriptionId }];
  } else if (!action.retryable && ["subscription_create", "subscription_cycle"].includes(invoice.billing_reason || "")) {
    type RecurringLine={type?:string;proration?:boolean;quantity?:number|null;price?:{id:string}|null;period?:{start:number;end:number};parent?:{subscription_item_details?:{proration?:boolean}};pricing?:{price_details?:{price?:string}}};
    const lines=(invoice.lines.data as unknown as RecurringLine[]).filter(line=>(line.type==="subscription"||!!line.parent?.subscription_item_details)&&!(line.proration??line.parent?.subscription_item_details?.proration));
    const trialStart=action.trialWindow?Date.parse(action.trialWindow.startsAt)/1000:undefined,trialEnd=action.trialWindow?Date.parse(action.trialWindow.expiresAt)/1000:undefined;
    // The invoice's original period is authoritative. Never classify a late
    // zero-dollar trial invoice from the subscription's current active status.
    const programmeStart=action.trialProgram===TRIAL_PROGRAM&&!!action.trialWindow&&invoice.billing_reason==="subscription_create";
    const initialDuringTrial=invoice.billing_reason==="subscription_create"&&trialStart!==undefined&&trialEnd!==undefined&&typeof invoice.created==="number"&&invoice.created>=trialStart&&invoice.created<trialEnd;
    const paidLines=lines.filter(line=>!(programmeStart||initialDuringTrial||trialStart!==undefined&&trialEnd!==undefined&&line.period&&line.period.start>=trialStart&&line.period.start<trialEnd));
    if(lines.length&&!paidLines.length){action.trialInvoice=true;return action;}
    if(programmeStart||initialDuringTrial){action.trialInvoice=true;return action;}
    const recurringLine=paidLines[0],priceId=recurringLine?.price?.id||recurringLine?.pricing?.price_details?.price;
    if(historicalPlan&&(invoice.lines.has_more||!paidLines.length||paidLines.some(line=>(line.price?.id||line.pricing?.price_details?.price)!==remote.items.data[0].price.id||line.quantity!==1)))throw new Error("Invoice does not match the accepted trial subscription price");
    const plan=priceId?(planFromPrice(priceId)||(historicalPlan&&priceId===remote.items.data[0].price.id?historicalPlan:null)):null;
    if(!plan||!invoice.id)throw new Error("Configure this subscription price before granting credits");
    action.grant={source:"subscription",reference:`invoice:${invoice.id}`,plan};
    action.paidInvoiceId=invoice.id;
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
