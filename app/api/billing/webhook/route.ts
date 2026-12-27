import { NextResponse } from "next/server";
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { applyBillingEvent, type BillingAction } from "@/lib/billing/events";
import { TOPUPS } from "@/lib/billing/plans";
import { idOf, invoiceAction, riskAction, subscriptionAction } from "@/lib/billing/stripe-actions";
import { stripeBillingConfigurationValid, stripeObjectMatchesBillingMode } from "@/lib/billing/mode";
import { readManagedTrialAccess } from "@/lib/billing/trial";
import { rememberTrialCardInTransaction, TRIAL_CARD_TYPE, TRIAL_BILLING_ORGANIZATION, TRIAL_PROGRAM, trialCardId } from "@/lib/billing/trial-eligibility";
import { fulfillManagedTrialCheckout, sendManagedTrialReminder } from "@/lib/billing/trial-stripe";
export async function POST(req: Request) {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key || !stripeBillingConfigurationValid() || !process.env.STRIPE_WEBHOOK_SECRET?.trim()) return NextResponse.json({ error: "Billing webhook is not configured" }, { status: 503 });
  const stripe = new Stripe(key, { apiVersion: "2025-02-24.acacia" }), signature = req.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing signature" }, { status: 400 });
  let event: Stripe.Event;
  try { event = stripe.webhooks.constructEvent(await req.text(), signature, process.env.STRIPE_WEBHOOK_SECRET); }
  catch { return NextResponse.json({ error: "Invalid signature" }, { status: 400 }); }
  if (!stripeObjectMatchesBillingMode(event.livemode)) return NextResponse.json({ error: "Billing event mode does not match this environment" }, { status: 400 });
  try {
    const existing = await prisma.billingEvent.findUnique({ where: { stripeEventId: event.id } });
    if (existing?.processed) return NextResponse.json({ received: true, duplicate: true });
    if(event.type==="payment_method.attached"){
      const method=event.data.object as Stripe.PaymentMethod,customerId=idOf(method.customer);
      const matches=customerId?await prisma.subscription.findMany({where:{stripeCustomerId:customerId},take:2}):[];
      const managed=matches.length===1?(await readManagedTrialAccess(matches[0].organizationId)).managed:false;
      const result=await prisma.$transaction(async tx=>{
        if(managed&&customerId)await rememberTrialCardInTransaction(tx,{methodId:method.id,customerId,methodType:method.type,fingerprint:method.card?.fingerprint,livemode:event.livemode,eventId:event.id});
        return applyBillingEvent(tx,event,null);
      });
      return NextResponse.json({received:true,...result});
    }
    if(event.type==="payment_method.detached"){
      const method=event.data.object as Stripe.PaymentMethod;
      const result=await prisma.$transaction(async tx=>{
        await tx.job.updateMany({where:{id:trialCardId(method.id),organizationId:TRIAL_BILLING_ORGANIZATION,type:TRIAL_CARD_TYPE},data:{status:"detached"}});
        return applyBillingEvent(tx,event,null);
      });
      return NextResponse.json({received:true,...result});
    }
    if(event.type==="customer.subscription.trial_will_end"){
      const reminder=await sendManagedTrialReminder(stripe,(event.data.object as Stripe.Subscription).id);
      if("pending" in reminder&&reminder.pending)return NextResponse.json({received:true,processed:false,pending:true},{status:500});
      const result=await prisma.$transaction(tx=>applyBillingEvent(tx,event,null));
      return NextResponse.json({received:true,...result});
    }
    let action: BillingAction | null = null;
    if (["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"].includes(event.type)) {
      action = await subscriptionAction(stripe, (event.data.object as Stripe.Subscription).id);
    } else if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") {
      const invoiceId = (event.data.object as Stripe.Invoice).id;
      if (!invoiceId) throw new Error("Invoice event is missing the invoice ID");
      action = await invoiceAction(stripe, invoiceId, event.type === "invoice.paid");
    } else if (["charge.dispute.created", "charge.refunded", "radar.early_fraud_warning.created"].includes(event.type)) {
      action = await riskAction(stripe, event.type, event.data.object as Stripe.Charge | Stripe.Dispute | Stripe.Radar.EarlyFraudWarning);
    } else if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      const session = event.data.object as Stripe.Checkout.Session;
      if(session.mode==="subscription"&&session.metadata?.trial_program===TRIAL_PROGRAM){
        const trial=await fulfillManagedTrialCheckout(stripe,session.id);
        if(trial.pending)return NextResponse.json({received:true,processed:false,pending:true},{status:500});
      }
      if (session.mode === "subscription" && idOf(session.subscription)) action = await subscriptionAction(stripe, idOf(session.subscription)!);
      if (session.mode === "payment" && session.payment_status === "paid") {
        const pack = session.metadata?.pack;
        if (session.metadata?.organizationId && pack && Object.prototype.hasOwnProperty.call(TOPUPS, pack)) {
          const expected = process.env[`STRIPE_TOPUP_${pack.toUpperCase()}_PRICE_ID`];
          const lines = await stripe.checkout.sessions.listLineItems(session.id, { limit: 2 });
          if (!expected || lines.data.length !== 1 || lines.data[0].price?.id !== expected || lines.data[0].quantity !== 1) throw new Error("Credit checkout price mismatch");
          action = { organizationId: session.metadata.organizationId, grant: { source: "topup", reference: `checkout:${session.id}`, pack: pack as keyof typeof TOPUPS } };
        }
      }
    }
    const result = await prisma.$transaction(tx => applyBillingEvent(tx, event, action));
    return NextResponse.json({ received: true, ...result }, { status: "processed" in result && result.processed === false ? 500 : 200 });
  } catch (error) {
    console.error("BILLING_EVENT_FAILED", { eventId: event.id, type: event.type, message: error instanceof Error ? error.message : "Unknown error" });
    // A failed or partially recorded event must remain retryable by Stripe.
    return NextResponse.json({ received: true, processed: false }, { status: 500 });
  }
}
