import { NextResponse } from "next/server";
import Stripe from "stripe";
import { tenantContext } from "@/lib/auth/context";
import { canManageBilling, billingBaseUrl } from "@/lib/billing/access";
import { stripeBillingConfigurationValid, stripeObjectMatchesBillingMode } from "@/lib/billing/mode";
import { apiError } from "@/lib/http/errors";
import { z } from "zod";
const schema = z.object({ pack: z.enum(["small", "medium", "large"]) });
export async function POST(req: Request) {
  try {
    const ctx = await tenantContext();
    if (!canManageBilling(ctx.role, ctx.isSuperAdmin)) return NextResponse.json({ error: "Only the workspace owner can buy credits." }, { status: 403 });
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) return NextResponse.json({ error: "Choose a listed credit pack." }, { status: 400 });
    const price = process.env[`STRIPE_TOPUP_${parsed.data.pack.toUpperCase()}_PRICE_ID`];
    if (!price?.trim() || !stripeBillingConfigurationValid() || !process.env.STRIPE_WEBHOOK_SECRET?.trim()) return NextResponse.json({ error: "Credit checkout is not configured." }, { status: 503 });
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!), base = billingBaseUrl();
    const actualPrice = await stripe.prices.retrieve(price);
    // Pack dollar amounts are configured in Stripe; never invent a local price.
    // A top-up must be a fixed, positive USD payment, not a subscription or a
    // metered/customer-chosen amount accidentally mapped to the pack.
    if (!stripeObjectMatchesBillingMode(actualPrice.livemode) || !actualPrice.active || actualPrice.currency !== "usd" || actualPrice.type !== "one_time" || actualPrice.recurring || actualPrice.billing_scheme !== "per_unit" || actualPrice.custom_unit_amount || !Number.isSafeInteger(actualPrice.unit_amount) || actualPrice.unit_amount! <= 0)
      return NextResponse.json({ error: "This credit pack’s checkout price needs configuration. No charge was made." }, { status: 503 });
    const session = await stripe.checkout.sessions.create({ mode: "payment", line_items: [{ price, quantity: 1 }], client_reference_id: ctx.organizationId, metadata: { organizationId: ctx.organizationId, pack: parsed.data.pack }, success_url: `${base}/usage?topup=success`, cancel_url: `${base}/usage` });
    return NextResponse.json({ url: session.url });
  } catch (error) { return apiError(error, "Could not open credit checkout."); }
}
