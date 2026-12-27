import Stripe from "stripe";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { readManagedTrialAccess } from "./trial";
import { PACKAGE_KEYS, PACKAGE_CATALOG, configuredPlanPrice, type PaidPackageKey } from "./packages";
import { billingBaseUrl } from "./access";
import { expectedStripeLivemode, stripeObjectMatchesBillingMode } from "./mode";
import { TRIAL_CHECKOUT_TYPE, TRIAL_PROGRAM, TRIAL_TERMS_VERSION, trialBillingEnabled, trialCheckoutId, TrialEligibilityError } from "./trial-eligibility";
import { TRIAL_CHECKOUT_API_VERSION, TRIAL_EXCLUDED_METHODS, trialSessionCollectsOnlyCards, type TrialPaymentMethodSettings } from "./trial-payment-methods";

export { TRIAL_CHECKOUT_API_VERSION, TRIAL_EXCLUDED_METHODS } from "./trial-payment-methods";
type TrialParameters = Stripe.Checkout.SessionCreateParams & TrialPaymentMethodSettings;
const receiptSchema = z.object({ version:z.literal(1),attemptId:z.string().uuid(),plan:z.enum(PACKAGE_KEYS),customerId:z.string().min(1),ownerUserId:z.string().min(1),acceptedBy:z.string().min(1),acceptedAt:z.string().datetime(),termsVersion:z.literal(TRIAL_TERMS_VERSION),acceptedMonthlyAmountCents:z.number().int().positive().optional(),livemode:z.boolean(),params:z.record(z.string(),z.unknown()),sessionId:z.string().optional(),url:z.string().optional() });
export type TrialCheckoutReceipt = Omit<z.infer<typeof receiptSchema>,"params"> & { params:TrialParameters };
export function readTrialCheckoutReceipt(value:unknown):TrialCheckoutReceipt|null {const result=receiptSchema.safeParse(value);return result.success?result.data as unknown as TrialCheckoutReceipt:null;}
export class TrialCheckoutError extends Error {constructor(message:string,public status=409){super(message);this.name="TrialCheckoutError";}}
const requestOptions={timeout:10000,maxNetworkRetries:0} as const;
const ended=(status:string)=>["canceled","incomplete_expired"].includes(status);
function sameReceipt(receipt:TrialCheckoutReceipt,plan:PaidPackageKey,customerId:string,ownerUserId:string,livemode:boolean){return receipt.plan===plan&&receipt.customerId===customerId&&receipt.ownerUserId===ownerUserId&&receipt.livemode===livemode&&receipt.params.line_items?.length===1&&receipt.params.line_items[0].price===configuredPlanPrice(plan);}
const cardOnly=trialSessionCollectsOnlyCards;

export async function createManagedTrialCheckout(stripe:Stripe,ctx:{organizationId:string;userId:string},plan:PaidPackageKey,customerId:string){
 if(!trialBillingEnabled())throw new TrialCheckoutError("Five-day checkout is being prepared. Please try again shortly.",503);
 const base=billingBaseUrl(),livemode=expectedStripeLivemode();
 return prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  const current=await tx.subscription.findUniqueOrThrow({where:{organizationId:ctx.organizationId}});
  if(current.stripeCustomerId!==customerId)throw new TrialCheckoutError("Billing customer changed. Reload before continuing.");
  const view=await readManagedTrialAccess(ctx.organizationId,tx);
  if(!view.managed||!view.record)throw new TrialEligibilityError("TRIAL_NOT_AVAILABLE");
  if(view.status==="active"||view.status==="paid")return{url:`${base}/trial`};
  if(view.status!=="awaiting_card")throw new TrialEligibilityError("TRIAL_ALREADY_USED");
  const subscriptions=await stripe.subscriptions.list({customer:customerId,status:"all",limit:100},requestOptions);
  if(subscriptions.has_more)throw new TrialCheckoutError("Billing history needs review before starting a trial.");
  const existing=subscriptions.data.find(sub=>!ended(sub.status));
  if(existing){if(existing.metadata?.trial_program===TRIAL_PROGRAM&&existing.metadata.organizationId===ctx.organizationId)return{url:`${base}/trial?checkout=return`};throw new TrialCheckoutError("Use Manage subscription for your existing plan.");}
  const open=await stripe.checkout.sessions.list({customer:customerId,status:"open",limit:100},{...requestOptions,apiVersion:TRIAL_CHECKOUT_API_VERSION});
  if(open.has_more)throw new TrialCheckoutError("Finish or close an existing checkout before starting another.");
  const id=trialCheckoutId(ctx.organizationId);
  let row=await prisma.job.findUnique({where:{id}}),receipt=readTrialCheckoutReceipt(row?.payload);
  if(row&&(row.organizationId!==ctx.organizationId||row.type!==TRIAL_CHECKOUT_TYPE||!receipt))throw new TrialCheckoutError("Trial checkout needs a support review.");
  const matching=open.data.find(session=>session.mode==="subscription"&&session.metadata?.trial_program===TRIAL_PROGRAM&&session.metadata.organizationId===ctx.organizationId&&session.metadata.plan===plan&&session.metadata.trial_terms===TRIAL_TERMS_VERSION&&session.metadata.trial_attempt===receipt?.attemptId);
  if(matching?.url&&receipt&&sameReceipt(receipt,plan,customerId,view.record.userId,livemode)){
   if(!stripeObjectMatchesBillingMode(matching.livemode)||!cardOnly(matching))throw new TrialCheckoutError("Card-only checkout needs configuration.",503);
   await prisma.job.update({where:{id},data:{status:"open",payload:{...receipt,sessionId:matching.id,url:matching.url} as unknown as import("@prisma/client").Prisma.InputJsonValue}});
   return{url:matching.url};
  }
  let reuse=!!row&&!!receipt&&["preparing","unknown"].includes(row.status);
  if(reuse&&receipt&&(!sameReceipt(receipt,plan,customerId,view.record.userId,livemode)||Date.now()-Date.parse(receipt.acceptedAt)>23*60*60*1000))throw new TrialCheckoutError("The previous trial checkout needs confirmation before another can start. Open your trial guide.");
  if(receipt?.sessionId&&!reuse){
   const previous=await stripe.checkout.sessions.retrieve(receipt.sessionId,{},{...requestOptions,apiVersion:TRIAL_CHECKOUT_API_VERSION});
   if(previous.status==="complete")return{url:`${base}/trial?checkout=return`};
   if(previous.status==="open"&&previous.mode==="subscription")await stripe.checkout.sessions.expire(previous.id,{},requestOptions);
  }
  for(const previous of open.data.filter(s=>s.mode==="subscription"&&s.id!==receipt?.sessionId))await stripe.checkout.sessions.expire(previous.id,{},requestOptions);
  if(!reuse){
   const attemptId=randomUUID(),metadata={trial_program:TRIAL_PROGRAM,organizationId:ctx.organizationId,plan,trial_user:view.record.userId,trial_attempt:attemptId,trial_terms:TRIAL_TERMS_VERSION};
   const params:TrialParameters={mode:"subscription",customer:customerId,client_reference_id:ctx.organizationId,metadata,subscription_data:{metadata,trial_period_days:5,trial_settings:{end_behavior:{missing_payment_method:"cancel"}}},line_items:[{price:configuredPlanPrice(plan)!,quantity:1}],payment_method_collection:"always",excluded_payment_method_types:[...TRIAL_EXCLUDED_METHODS],wallet_options:{link:{display:"never"}},integration_identifier:`rumi_five_day_trial_${Array.from(randomBytes(8),v=>String.fromCharCode(97+v%26)).join("")}`,custom_text:{submit:{message:`No subscription charge for 5 days. Then $${PACKAGE_CATALOG[plan].priceUsd} USD/month automatically unless canceled before the trial ends. Includes 100 trial credits and one creation per trial day. Cancel in Rumi Billing. Paid charges are normally non-refundable; support reviews exceptions and your legal rights remain.`}},success_url:`${base}/trial?checkout=return`,cancel_url:`${base}/billing?trial=cancelled`};
   receipt={version:1,attemptId,plan,customerId,ownerUserId:view.record.userId,acceptedBy:ctx.userId,acceptedAt:new Date().toISOString(),termsVersion:TRIAL_TERMS_VERSION,acceptedMonthlyAmountCents:PACKAGE_CATALOG[plan].priceUsd*100,livemode,params};
   // Deliberately commit the idempotency receipt BEFORE calling Stripe. An outer
   // transaction rollback cannot erase the key after an ambiguous API response.
   row=await prisma.job.upsert({where:{id},update:{status:"preparing",payload:receipt as unknown as import("@prisma/client").Prisma.InputJsonValue},create:{id,organizationId:ctx.organizationId,type:TRIAL_CHECKOUT_TYPE,status:"preparing",payload:receipt as unknown as import("@prisma/client").Prisma.InputJsonValue}});
  }
  const prepared=receipt!;
  let session:Stripe.Checkout.Session;
  try{session=await stripe.checkout.sessions.create(prepared.params,{...requestOptions,apiVersion:TRIAL_CHECKOUT_API_VERSION,idempotencyKey:`rumi-trial-checkout:${prepared.attemptId}`});}
  catch(error){
   const provider=error as {statusCode?:number};const definitive=provider.statusCode===400||provider.statusCode===401||provider.statusCode===403;
   await prisma.job.update({where:{id},data:{status:definitive?"failed":"unknown",error:definitive?"Trial checkout configuration needs review.":"Checkout confirmation is delayed. Retry the same plan to recover the same session."}});
   throw new TrialCheckoutError(definitive?"Trial checkout is not ready. No subscription was started.":"Checkout confirmation is delayed. Check the trial guide before starting another.",503);
  }
  if(!stripeObjectMatchesBillingMode(session.livemode)||!cardOnly(session)||!session.url){
   if(session.status==="open")await stripe.checkout.sessions.expire(session.id,{},requestOptions);
   await prisma.job.update({where:{id},data:{status:"failed",payload:{...prepared,sessionId:session.id} as unknown as import("@prisma/client").Prisma.InputJsonValue,error:"Card-only trial checkout needs configuration."}});
   throw new TrialCheckoutError("Card-only trial checkout needs configuration. No trial was activated.",503);
  }
  await prisma.job.update({where:{id},data:{status:"open",payload:{...prepared,sessionId:session.id,url:session.url} as unknown as import("@prisma/client").Prisma.InputJsonValue,error:null}});
  return{url:session.url};
 },{timeout:60000});
}
