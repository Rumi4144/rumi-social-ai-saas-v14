import Stripe from "stripe";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { billingBaseUrl } from "./access";
import { stripeBillingConfigurationValid, stripeObjectMatchesBillingMode } from "./mode";
import { PACKAGE_CATALOG, PACKAGE_KEYS, type PaidPackageKey } from "./packages";
import { activateTrialInTransaction, readTrialAccess, trialRecordId, TRIAL_ACCESS_TYPE, TRIAL_CREDITS } from "./trial";
import { claimExistingTrialBusinessesInTransaction } from "./trial-business";
import { grantCreditsInTransaction } from "./grants";
import { resetSender } from "@/lib/auth/password-reset";
import { TRIAL_PROGRAM, TRIAL_TERMS_VERSION, TRIAL_CHECKOUT_TYPE, TRIAL_RETRY_TYPE, TRIAL_BILLING_ORGANIZATION, trialCheckoutId, identityHash, readConfirmedTrialCard, claimTrialIdentityInTransaction, TrialCardPendingError, TrialEligibilityError } from "./trial-eligibility";
import { TRIAL_CHECKOUT_API_VERSION, trialSessionCollectsOnlyCards } from "./trial-payment-methods";

type Receipt = {version:1;attemptId:string;plan:PaidPackageKey;customerId:string;ownerUserId:string;acceptedBy:string;acceptedAt:string;termsVersion:string;livemode:boolean;acceptedMonthlyAmountCents?:number;params:Stripe.Checkout.SessionCreateParams;sessionId?:string;url?:string};
export type TrialFulfillment = {activated:boolean;pending?:boolean;rejected?:boolean;expired?:boolean;ignored?:boolean;organizationId?:string;subscriptionId?:string;reason?:string};
const objectId=(value:unknown):string|null=>typeof value==="string"?value:value&&typeof value==="object"&&typeof (value as {id?:unknown}).id==="string"?(value as {id:string}).id:null;
const trialSeconds=5*86400;
const isPlan=(plan:unknown):plan is PaidPackageKey=>typeof plan==="string"&&(PACKAGE_KEYS as readonly string[]).includes(plan);
function receiptOf(value:unknown):Receipt|null {
  const p=value as Receipt;
  if(!p||p.version!==1||!isPlan(p.plan)||!/^cus_[A-Za-z0-9_]+$/.test(p.customerId)||!p.ownerUserId||!p.acceptedBy||!/^[-a-f0-9]{36}$/i.test(p.attemptId)||Number.isNaN(Date.parse(p.acceptedAt))||p.termsVersion!==TRIAL_TERMS_VERSION||typeof p.livemode!=="boolean"||!p.params||p.acceptedMonthlyAmountCents!==undefined&&(!Number.isSafeInteger(p.acceptedMonthlyAmountCents)||p.acceptedMonthlyAmountCents<=0))return null;
  return p;
}
function metadataMatches(metadata:Stripe.Metadata|null|undefined,org:string,p:Receipt){return metadata?.trial_program===TRIAL_PROGRAM&&metadata.organizationId===org&&metadata.plan===p.plan&&metadata.trial_user===p.ownerUserId&&metadata.trial_attempt===p.attemptId&&metadata.trial_terms===TRIAL_TERMS_VERSION;}
const acceptedPriceId=(p:Receipt)=>p.params.line_items?.[0]?.price;
function paramsMatch(org:string,p:Receipt){const params=p.params;return params.mode==="subscription"&&objectId(params.customer)===p.customerId&&params.client_reference_id===org&&metadataMatches(params.metadata as Stripe.Metadata,org,p)&&metadataMatches(params.subscription_data?.metadata as Stripe.Metadata,org,p)&&params.subscription_data?.trial_period_days===5&&params.payment_method_collection==="always"&&params.line_items?.length===1&&typeof acceptedPriceId(p)==="string"&&!!acceptedPriceId(p)&&params.line_items[0].quantity===1;}
async function receiptFor(org:string,db:Pick<Prisma.TransactionClient,"job">=prisma){const row=await db.job.findFirst({where:{id:trialCheckoutId(org),organizationId:org,type:TRIAL_CHECKOUT_TYPE}});const receipt=receiptOf(row?.payload);return row&&receipt?{row,receipt}:null;}
function sessionMatches(session:Stripe.Checkout.Session,org:string,p:Receipt){return objectId(session.customer)===p.customerId&&session.client_reference_id===org&&metadataMatches(session.metadata,org,p)&&session.livemode===p.livemode&&stripeObjectMatchesBillingMode(session.livemode)&&(!p.sessionId||p.sessionId===session.id)&&paramsMatch(org,p);}
function subOwned(sub:Stripe.Subscription,org:string,p:Receipt){return objectId(sub.customer)===p.customerId&&metadataMatches(sub.metadata,org,p)&&sub.livemode===p.livemode&&stripeObjectMatchesBillingMode(sub.livemode);}
function planPriceMatches(price:Stripe.Price,p:Receipt){return price.id===acceptedPriceId(p)&&price.currency==="usd"&&price.unit_amount===(p.acceptedMonthlyAmountCents??PACKAGE_CATALOG[p.plan].priceUsd*100)&&price.recurring?.interval==="month"&&price.recurring.interval_count===1;}
function subMatches(sub:Stripe.Subscription,org:string,p:Receipt){return subOwned(sub,org,p)&&sub.items.data.length===1&&sub.items.data[0].quantity===1&&planPriceMatches(sub.items.data[0].price,p)&&Number.isInteger(sub.trial_start)&&Number.isInteger(sub.trial_end)&&(sub.trial_end! - sub.trial_start!)===trialSeconds;}
function ownedSession(session:Stripe.Checkout.Session,p:Receipt){return objectId(session.customer)===p.customerId&&session.metadata?.trial_attempt===p.attemptId;}
async function findAttemptSession(stripe:Stripe,p:Receipt,completedOnly=false):Promise<Stripe.Checkout.Session|null>{
  if(p.sessionId)return stripe.checkout.sessions.retrieve(p.sessionId,{}, {apiVersion:TRIAL_CHECKOUT_API_VERSION});
  let cursor:string|undefined,found:Stripe.Checkout.Session|undefined;
  for(let page=0;page<10;page++){
    const rows=await stripe.checkout.sessions.list({customer:p.customerId,limit:100,...(completedOnly?{status:"complete" as const}:{}),...(cursor?{starting_after:cursor}:{})});
    const matches=rows.data.filter(session=>ownedSession(session,p));
    if(matches.length>1)throw new TrialEligibilityError("TRIAL_SESSION_AMBIGUOUS","Trial checkout needs a billing review.");
    if(matches.length){if(found&&found.id!==matches[0].id)throw new TrialEligibilityError("TRIAL_SESSION_AMBIGUOUS","Trial checkout needs a billing review.");found=matches[0];}
    if(!rows.has_more||!rows.data.length)return found?stripe.checkout.sessions.retrieve(found.id,{}, {apiVersion:TRIAL_CHECKOUT_API_VERSION}):null;cursor=rows.data.at(-1)!.id;
  }
  return null;
}
function stripeClient(){if(!stripeBillingConfigurationValid())throw new Error("TRIAL_BILLING_CONFIGURATION");return new Stripe(process.env.STRIPE_SECRET_KEY!,{timeout:10000,maxNetworkRetries:0});}

export async function reconcileManagedTrialCheckout(stripe:Stripe,organizationId:string):Promise<TrialFulfillment>{
  const saved=await receiptFor(organizationId);if(!saved)return{activated:false,pending:true,organizationId};
  const session=await findAttemptSession(stripe,saved.receipt,true);if(!session||session.status!=="complete")return{activated:false,pending:true,organizationId};
  return fulfillManagedTrialCheckout(stripe,session.id);
}
export async function fulfillManagedTrialCheckout(stripe:Stripe,sessionId:string):Promise<TrialFulfillment>{
  const session=await stripe.checkout.sessions.retrieve(sessionId,{}, {apiVersion:TRIAL_CHECKOUT_API_VERSION}),org=session.client_reference_id;
  if(!org||session.metadata?.trial_program!==TRIAL_PROGRAM)return{activated:false,ignored:true};
  const saved=await receiptFor(org);if(!saved||!sessionMatches(session,org,saved.receipt))return{activated:false,ignored:true,organizationId:org,reason:"TRIAL_SESSION_MISMATCH"};
  const p=saved.receipt,subscriptionId=objectId(session.subscription);
  if(session.status!=="complete"||!subscriptionId)return{activated:false,pending:true,organizationId:org};
  const sub=await stripe.subscriptions.retrieve(subscriptionId);
  if(!subMatches(sub,org,p)||session.mode!=="subscription"||!["no_payment_required","paid"].includes(session.payment_status)||session.amount_total!==0||!trialSessionCollectsOnlyCards(session)){
    await rejectManagedTrialAndCancel(org,"trial_checkout_mismatch",subscriptionId);return{activated:false,rejected:true,organizationId:org,subscriptionId,reason:"TRIAL_CHECKOUT_MISMATCH"};
  }
  const local=await prisma.subscription.findUnique({where:{organizationId:org}}),trialRow=await prisma.job.findFirst({where:{id:trialRecordId(org),organizationId:org,type:TRIAL_ACCESS_TYPE}}),prior=readTrialAccess(trialRow?.payload);
  // A delayed session must never downgrade a replacement or a paid conversion.
  if(!prior||prior.userId!==p.ownerUserId||prior.state==="converted"||local?.status==="active"||local?.stripeSubscriptionId&&local.stripeSubscriptionId!==subscriptionId)return{activated:false,ignored:true,organizationId:org,subscriptionId};
  if(prior.state==="active"&&prior.subscriptionId===subscriptionId)return{activated:false,organizationId:org,subscriptionId};
  if(prior.state!=="awaiting_card"||sub.status!=="trialing"||sub.trial_start!*1000>Date.now()||sub.trial_end!*1000<=Date.now()){
    await rejectManagedTrialAndCancel(org,"trial_not_active",subscriptionId);return{activated:false,rejected:true,expired:sub.trial_end!*1000<=Date.now(),organizationId:org,subscriptionId};
  }
  const lines=await stripe.checkout.sessions.listLineItems(session.id,{limit:2});
  if(lines.has_more||lines.data.length!==1||lines.data[0].quantity!==1||lines.data[0].price?.id!==acceptedPriceId(p)){
    await rejectManagedTrialAndCancel(org,"trial_price_mismatch",subscriptionId);return{activated:false,rejected:true,organizationId:org,subscriptionId,reason:"TRIAL_PRICE_MISMATCH"};
  }
  let methodId=objectId(sub.default_payment_method);
  if(!methodId){const customer=await stripe.customers.retrieve(p.customerId);if(!customer.deleted)methodId=objectId(customer.invoice_settings.default_payment_method);}
  if(!methodId){await prisma.job.updateMany({where:{id:saved.row.id,organizationId:org,status:{notIn:["activated","rejected","expired"]}},data:{status:"awaiting_card_event"}});return{activated:false,pending:true,organizationId:org,subscriptionId};}
  try {
    return await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "organizationId" = ${org} FOR UPDATE`;
      const current=await tx.subscription.findUniqueOrThrow({where:{organizationId:org}}),receipt=await receiptFor(org,tx),row=await tx.job.findFirst({where:{id:trialRecordId(org),organizationId:org,type:TRIAL_ACCESS_TYPE}}),trial=readTrialAccess(row?.payload);
      if(!receipt||receipt.receipt.attemptId!==p.attemptId||!sessionMatches(session,org,receipt.receipt)||!trial||trial.userId!==p.ownerUserId)return{activated:false,ignored:true,organizationId:org,subscriptionId};
      if(trial.state==="converted"||current.status==="active"||current.stripeSubscriptionId&&current.stripeSubscriptionId!==subscriptionId)return{activated:false,ignored:true,organizationId:org,subscriptionId};
      if(trial.state!=="awaiting_card")return{activated:false,organizationId:org,subscriptionId};
      if(current.stripeCustomerId!==p.customerId)throw new TrialEligibilityError("TRIAL_CUSTOMER_MISMATCH");
      if(sub.trial_end!*1000<=Date.now())throw new TrialEligibilityError("TRIAL_EXPIRED","The trial ended before card confirmation completed.");
      const user=await tx.user.findUnique({where:{id:p.ownerUserId},select:{id:true,email:true}});if(!user)throw new TrialEligibilityError("TRIAL_IDENTITY_INVALID");
      const cardHash=await readConfirmedTrialCard(tx,{methodId:methodId!,customerId:p.customerId,livemode:p.livemode});
      await claimTrialIdentityInTransaction(tx,{organizationId:org,userId:user.id,email:user.email,cardHash,subscriptionId});
      await claimExistingTrialBusinessesInTransaction(tx,org,{activate:true});
      const activation=await activateTrialInTransaction(tx,{organizationId:org,userId:user.id,startsAt:new Date(sub.trial_start!*1000),expiresAt:new Date(sub.trial_end!*1000),subscriptionId,plan:p.plan});
      if(activation.activated)await grantCreditsInTransaction(tx,org,TRIAL_CREDITS,`trial:${org}`,"trial");
      await tx.subscription.update({where:{organizationId:org},data:{stripeCustomerId:p.customerId,stripeSubscriptionId:subscriptionId,status:"trialing",plan:p.plan}});
      await tx.job.update({where:{id:receipt.row.id},data:{status:"activated",payload:{...receipt.receipt,sessionId:session.id} as unknown as Prisma.InputJsonValue}});
      return{activated:activation.activated,organizationId:org,subscriptionId};
    },{timeout:15000});
  }catch(error){
    if(error instanceof TrialCardPendingError){await prisma.job.updateMany({where:{id:saved.row.id,organizationId:org,status:{notIn:["activated","rejected","expired"]}},data:{status:"awaiting_card_event"}});return{activated:false,pending:true,organizationId:org,subscriptionId};}
    if(error instanceof TrialEligibilityError||(error as {code?:string})?.code==="TRIAL_BUSINESS_USED"){
      const reason=error instanceof TrialEligibilityError?error.code:"TRIAL_BUSINESS_USED";await rejectManagedTrialAndCancel(org,reason,subscriptionId);return{activated:false,rejected:true,organizationId:org,subscriptionId,reason};
    }
    throw error;
  }
}

type CancelAttempt = {version:1;organizationId:string;reasonCode:string;subscriptionId?:string;livemode:boolean};
const retryId=(org:string,subId?:string)=>`trial-cancel:${identityHash(JSON.stringify([org,subId||"pending"])).slice(0,40)}`;
async function saveRetry(input:CancelAttempt,db:Pick<Prisma.TransactionClient,"job">=prisma){return db.job.upsert({where:{id:retryId(input.organizationId,input.subscriptionId)},update:{status:"pending",payload:input,error:"Trial cancellation needs a retry."},create:{id:retryId(input.organizationId,input.subscriptionId),organizationId:TRIAL_BILLING_ORGANIZATION,type:TRIAL_RETRY_TYPE,status:"pending",payload:input,error:"Trial cancellation needs a retry."}});}
async function cancelRejected(stripe:Stripe,org:string,subscriptionId?:string){
  const saved=await receiptFor(org),row=await prisma.job.findFirst({where:{id:trialRecordId(org),organizationId:org,type:TRIAL_ACCESS_TYPE}}),trial=readTrialAccess(row?.payload),local=await prisma.subscription.findUnique({where:{organizationId:org}});
  if(!saved||!trial||trial.state!=="rejected"||local?.status==="active"||trial.convertedSubscriptionId)return{done:true,skipped:true};
  const p=saved.receipt;let id=subscriptionId||trial.subscriptionId||local?.stripeSubscriptionId||undefined;
  if(local?.stripeCustomerId!==p.customerId||id&&local.stripeSubscriptionId&&id!==local.stripeSubscriptionId)return{done:true,skipped:true};
  const session=await findAttemptSession(stripe,p);if(!session)return{done:false};
  if(!sessionMatches(session,org,p))return{done:true,skipped:true};
  if(session.status==="open"){await stripe.checkout.sessions.expire(session.id);return{done:true,sessionExpired:true};}
  const linkedSubscription=objectId(session.subscription);
  if(id&&linkedSubscription!==id)return{done:true,skipped:true};id=linkedSubscription||undefined;if(!id)return{done:session.status==="expired"};
  const remote=await stripe.subscriptions.retrieve(id);
  if(!subOwned(remote,org,p)||remote.status!=="trialing"||remote.trial_end!*1000<=Date.now())return{done:true,skipped:true};
  if(remote.trial_end!*1000-Date.now()<30000)return{done:false,review:true};
  // Re-read local ownership immediately before the external write.
  const fresh=await prisma.subscription.findUnique({where:{organizationId:org}}),access=await prisma.job.findFirst({where:{id:trialRecordId(org),organizationId:org,type:TRIAL_ACCESS_TYPE}});
  if(fresh?.status==="active"||fresh?.stripeCustomerId!==p.customerId||fresh?.stripeSubscriptionId&&fresh.stripeSubscriptionId!==id||readTrialAccess(access?.payload)?.state!=="rejected")return{done:true,skipped:true};
  await stripe.subscriptions.cancel(id,{invoice_now:false,prorate:false});
  await prisma.subscription.updateMany({where:{organizationId:org,stripeCustomerId:p.customerId,OR:[{stripeSubscriptionId:id},{stripeSubscriptionId:null}],status:{not:"active"}},data:{status:"canceled"}});
  return{done:true,cancelled:true};
}
export async function rejectManagedTrialAndCancel(org:string,reasonCode:string,subscriptionId?:string){
  const receipt=await receiptFor(org);if(!receipt)return{rejected:false,skipped:true};
  const local=await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "organizationId" = ${org} FOR UPDATE`;
    const currentReceipt=await receiptFor(org,tx);if(!currentReceipt||currentReceipt.receipt.attemptId!==receipt.receipt.attemptId)return null;
    const sub=await tx.subscription.findUnique({where:{organizationId:org}}),row=await tx.job.findFirst({where:{id:trialRecordId(org),organizationId:org,type:TRIAL_ACCESS_TYPE}}),trial=readTrialAccess(row?.payload);
    if(!sub||!row||!trial||trial.state==="converted"||sub.status==="active"||subscriptionId&&sub.stripeSubscriptionId&&subscriptionId!==sub.stripeSubscriptionId)return null;
    if(reasonCode==="trial_card_confirmation_timeout"&&(trial.state!=="awaiting_card"||currentReceipt.row.status==="activated"))return null;
    const id=subscriptionId||trial.subscriptionId||sub.stripeSubscriptionId||undefined;
    if(id&&sub.stripeSubscriptionId&&id!==sub.stripeSubscriptionId)return null;
    await tx.job.update({where:{id:row.id},data:{status:"rejected",payload:{...trial,state:"rejected"}}});
    if(!["canceled","incomplete_expired"].includes(sub.status))await tx.subscription.update({where:{organizationId:org},data:{status:"billing_review"}});
    await tx.job.update({where:{id:receipt.row.id},data:{status:"rejected",error:"Trial activation needs a billing review.",result:{reasonCode}}});
    const payload={version:1 as const,organizationId:org,reasonCode,subscriptionId:id,livemode:receipt.receipt.livemode};
    const retry=await saveRetry(payload,tx);return{...payload,retryJobId:retry.id};
  });
  if(!local)return{rejected:false,skipped:true};
  const retry={id:local.retryJobId};
  try{const result=await cancelRejected(stripeClient(),org,local.subscriptionId);await prisma.job.update({where:{id:retry.id},data:{status:result.done?"complete":"pending",error:result.done?null:"Trial cancellation is awaiting confirmation.",result}});return{rejected:true,...result};}
  catch{return{rejected:true,pending:true};}
}
export async function retryRejectedTrials(){
  const rows=await prisma.job.findMany({where:{organizationId:TRIAL_BILLING_ORGANIZATION,type:TRIAL_RETRY_TYPE,OR:[{status:"pending"},{status:"processing",updatedAt:{lt:new Date(Date.now()-180000)}}]},orderBy:{updatedAt:"asc"},take:10});
  const stripe=stripeClient(),startedAt=Date.now();let processed=0,pending=0,reconciled=0,unfulfilledCanceled=0;
  for(const row of rows){if(Date.now()-startedAt>50000)break;const claimed=await prisma.job.updateMany({where:{id:row.id,organizationId:TRIAL_BILLING_ORGANIZATION,type:TRIAL_RETRY_TYPE,status:row.status,updatedAt:row.updatedAt},data:{status:"processing",attempts:{increment:1}}});if(!claimed.count)continue;
    const p=row.payload as CancelAttempt;if(p.version!==1||!p.organizationId||!stripeObjectMatchesBillingMode(p.livemode)){await prisma.job.update({where:{id:row.id},data:{status:"review",error:"Trial retry needs review."}});continue;}
    try{const result=await cancelRejected(stripe,p.organizationId,p.subscriptionId);await prisma.job.update({where:{id:row.id},data:{status:result.done?"complete":"pending",result,error:result.done?null:"Trial cancellation is awaiting confirmation."}});if(!result.done)pending++;}
    catch{pending++;await prisma.job.update({where:{id:row.id},data:{status:"pending",error:"Trial cancellation needs a retry."}});}processed++;
  }
  // A lost completion webhook or missing signed card event must not leave an
  // unfulfilled free trial silently reaching its first paid renewal.
  const awaiting=await prisma.job.findMany({where:{type:TRIAL_CHECKOUT_TYPE,status:{in:["open","unknown","preparing","awaiting_card_event"]}},orderBy:{updatedAt:"asc"},take:20});
  for(const row of awaiting){
    if(Date.now()-startedAt>50000)break;
    const receipt=receiptOf(row.payload);
    if(!receipt||!paramsMatch(row.organizationId,receipt)||!stripeObjectMatchesBillingMode(receipt.livemode)){
      await prisma.job.updateMany({where:{id:row.id,organizationId:row.organizationId,type:TRIAL_CHECKOUT_TYPE,status:row.status,updatedAt:row.updatedAt},data:{status:"review",error:"Trial checkout confirmation needs a configuration review."}});
      continue;
    }
    try{
      const session=await findAttemptSession(stripe,receipt);if(!session||!sessionMatches(session,row.organizationId,receipt))continue;
      if(session.status==="expired"){await prisma.job.updateMany({where:{id:row.id,organizationId:row.organizationId,payload:{path:["attemptId"],equals:receipt.attemptId},status:{notIn:["activated","rejected","expired"]}},data:{status:"expired",error:null}});continue;}
      if(session.status!=="complete")continue;
      const result=await fulfillManagedTrialCheckout(stripe,session.id);if(result.activated){reconciled++;continue;}
      if(!result.pending)continue;
      const id=objectId(session.subscription);if(!id)continue;
      const sub=await stripe.subscriptions.retrieve(id);
      if(subOwned(sub,row.organizationId,receipt)&&sub.status==="trialing"&&Number.isInteger(sub.trial_start)&&Date.now()-sub.trial_start!*1000>=3600000){
        const canceled=await rejectManagedTrialAndCancel(row.organizationId,"trial_card_confirmation_timeout",id);if(canceled.rejected)unfulfilledCanceled++;
      }
    }catch{pending++;await prisma.job.updateMany({where:{id:row.id,organizationId:row.organizationId,payload:{path:["attemptId"],equals:receipt.attemptId},status:{notIn:["activated","rejected","expired"]}},data:{error:"Trial confirmation needs another check."}});}
    finally {await prisma.job.updateMany({where:{id:row.id,organizationId:row.organizationId,payload:{path:["attemptId"],equals:receipt.attemptId},status:{in:["open","unknown","preparing","awaiting_card_event"]}},data:{updatedAt:new Date()}});}
  }
  return{processed,pending,reconciled,unfulfilledCanceled};
}

export async function sendManagedTrialReminder(stripe:Stripe,subscriptionId:string){
  const remote=await stripe.subscriptions.retrieve(subscriptionId),org=remote.metadata.organizationId;if(!org||remote.metadata.trial_program!==TRIAL_PROGRAM||remote.status!=="trialing"||remote.cancel_at_period_end||!remote.trial_end||remote.trial_end*1000<=Date.now())return{sent:false,skipped:true};
  const saved=await receiptFor(org),row=await prisma.job.findFirst({where:{id:trialRecordId(org),organizationId:org,type:TRIAL_ACCESS_TYPE}}),trial=readTrialAccess(row?.payload),sub=await prisma.subscription.findUnique({where:{organizationId:org}});
  if(!saved||!trial||trial.state!=="active"||trial.subscriptionId!==subscriptionId||sub?.status!=="trialing"||sub.stripeSubscriptionId!==subscriptionId||sub.stripeCustomerId!==saved.receipt.customerId||!subMatches(remote,org,saved.receipt)||trial.expiresAt!==new Date(remote.trial_end*1000).toISOString())return{sent:false,skipped:true};
  const user=await prisma.user.findUnique({where:{id:saved.receipt.ownerUserId},select:{email:true}});if(!user||!process.env.RESEND_API_KEY?.trim()||!resetSender())throw new Error("TRIAL_REMINDER_CONFIGURATION");
  const billingUrl=`${billingBaseUrl()}/billing`,id=`trial-reminder:${identityHash(`${subscriptionId}:${remote.trial_end}`).slice(0,40)}`,plan=PACKAGE_CATALOG[saved.receipt.plan],renewalPriceUsd=(saved.receipt.acceptedMonthlyAmountCents??plan.priceUsd*100)/100;
  await prisma.job.upsert({where:{id},update:{},create:{id,organizationId:org,type:"TRIAL_REMINDER",status:"queued",payload:{version:1,subscriptionId,trialEnd:remote.trial_end,livemode:remote.livemode}}});
  const claimed=await prisma.job.updateMany({where:{id,organizationId:org,type:"TRIAL_REMINDER",status:{in:["queued","failed"]}},data:{status:"sending",attempts:{increment:1}}});
  if(!claimed.count){
    const saved=await prisma.job.findUnique({where:{id}});
    if(saved?.status==="sent")return{sent:false,duplicate:true};
    if(saved?.status==="unknown"||saved?.status==="sending"&&saved.updatedAt.getTime()<Date.now()-180000){
      await prisma.job.updateMany({where:{id,organizationId:org,type:"TRIAL_REMINDER",status:saved.status,updatedAt:saved.updatedAt},data:{status:"review",error:"Trial reminder delivery is unconfirmed. Review before resending."}});
      return{sent:false,pending:true,review:true};
    }
    return{sent:false,pending:true,...(saved?.status==="review"?{review:true}:{})};
  }
  try{
    const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,"Content-Type":"application/json","Idempotency-Key":id},body:JSON.stringify({from:resetSender(),to:[user.email],subject:"Your five-day Rumi Social AI trial is ending",text:[`Your five-day Rumi Social AI trial ends on ${new Date(remote.trial_end*1000).toISOString()}.`,`Your selected ${plan.label} subscription then renews at $${renewalPriceUsd} USD per month before applicable tax unless you cancel before that time.`,`To cancel renewal, open ${billingUrl}, choose Manage subscription, and confirm cancellation in Stripe's customer portal.`,`Your saved files stay available. Paid subscription charges are non-refundable under our standard policy except where required by law; exceptional requests may be reviewed internally and are not guaranteed.`].join("\n\n")}),signal:AbortSignal.timeout(10000)});
    if(!response.ok){await prisma.job.update({where:{id},data:{status:response.status>=500?"unknown":"failed",error:"Trial reminder delivery was not confirmed."}});return{sent:false,pending:true};}
    await prisma.job.update({where:{id},data:{status:"sent",error:null}});return{sent:true};
  }catch{await prisma.job.update({where:{id},data:{status:"unknown",error:"Trial reminder delivery was not confirmed. Review before resending."}});return{sent:false,pending:true};}
}
