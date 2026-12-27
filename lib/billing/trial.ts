import { createHash } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { TrialPublicState, TrialSlotKey } from "./trial-types";
export const TRIAL_PROGRAM="five_day_daily_v1";
export const TRIAL_DAYS=5, TRIAL_CREDITS=100, TRIAL_ACCESS_TYPE="TRIAL_ACCESS", TRIAL_DAY_MS=86400000;
export const TRIAL_SLOTS=[{key:"image1",day:1,credits:3},{key:"image2",day:2,credits:3},{key:"reel",day:3,credits:7},{key:"video",day:4,credits:40},{key:"presenter",day:5,credits:30}] as const;
export const trialRecordId=(organizationId:string)=>`trial-access-${createHash("sha256").update(organizationId).digest("hex").slice(0,40)}`;
const claim=z.object({key:z.enum(["image1","image2","reel","video","presenter"]),requestId:z.string().min(1),jobId:z.string().min(1),reservedAt:z.string().datetime(),dayUsed:z.number().int().min(1).max(5)});
const schema=z.object({version:z.literal(2),days:z.literal(5),userId:z.string().min(1),state:z.enum(["awaiting_card","active","expired","canceled","rejected","converted"]),startsAt:z.string().datetime().optional(),expiresAt:z.string().datetime().optional(),subscriptionId:z.string().min(1).optional(),plan:z.string().min(1).optional(),convertedSubscriptionId:z.string().min(1).optional(),convertedAt:z.string().datetime().optional(),convertedInvoiceId:z.string().min(1).optional(),claims:z.array(claim).max(5)});
export type TrialRecord=z.infer<typeof schema>;
type Database=Pick<Prisma.TransactionClient,"job"|"subscription"|"creditLedger">;
import { TrialAccessError } from "./trial-errors";
export { TrialAccessError } from "./trial-errors";
export function readTrialAccess(value:unknown):TrialRecord|null{
 const parsed=schema.safeParse(value);if(!parsed.success)return null;const p=parsed.data;
 if(p.state!=="awaiting_card"&&!["canceled","rejected","converted"].includes(p.state)&&(!p.startsAt||!p.expiresAt||!p.subscriptionId||!p.plan))return null;
 if(p.state==="converted"&&(!p.convertedAt||!p.convertedInvoiceId||!(p.convertedSubscriptionId||p.subscriptionId)))return null;
 if(p.startsAt||p.expiresAt){if(!p.startsAt||!p.expiresAt||Date.parse(p.expiresAt)-Date.parse(p.startsAt)!==TRIAL_DAYS*TRIAL_DAY_MS)return null;}
 if(new Set(p.claims.map(c=>c.key)).size!==p.claims.length||new Set(p.claims.map(c=>c.dayUsed)).size!==p.claims.length||new Set(p.claims.map(c=>c.jobId)).size!==p.claims.length||new Set(p.claims.map(c=>c.requestId)).size!==p.claims.length)return null;
 if(p.claims.some(c=>!p.startsAt||c.dayUsed!==Math.floor((Date.parse(c.reservedAt)-Date.parse(p.startsAt))/TRIAL_DAY_MS)+1||TRIAL_SLOTS.find(s=>s.key===c.key)!.day>c.dayUsed))return null;
 return p;
}
export function trialAccessState(record:TrialRecord|null,exists:boolean,subscription:{status?:string|null;plan?:string|null;stripeSubscriptionId?:string|null}|null,now=new Date()):TrialPublicState{
 const base={managed:exists,paid:false,day:null,startsAt:record?.startsAt||null,expiresAt:record?.expiresAt||null,dailyLimitUsed:false,nextCreationAt:null};
 let status:TrialPublicState["status"]="legacy",day:number|null=null;
 if(exists){status="invalid";if(record){
  if(record.state==="converted"&&subscription?.status==="active"&&!!subscription.plan&&subscription.plan!=="trial"&&subscription.stripeSubscriptionId===(record.convertedSubscriptionId||record.subscriptionId))status="paid";
  else if(["awaiting_card","canceled","rejected"].includes(record.state))status=record.state as "awaiting_card"|"canceled"|"rejected";
  else if(!record.startsAt||!record.expiresAt||now.getTime()<Date.parse(record.startsAt))status="invalid";
  else if(now.getTime()>=Date.parse(record.expiresAt)||record.state==="expired"||record.state==="converted")status="expired";
  else if(subscription?.status!=="trialing"||subscription.stripeSubscriptionId!==record.subscriptionId)status="canceled";
  else{status="active";day=Math.floor((now.getTime()-Date.parse(record.startsAt))/TRIAL_DAY_MS)+1;}
 }}
 const dailyLimitUsed=!!day&&!!record?.claims.some(c=>c.dayUsed===day);
 return{...base,status,paid:status==="paid",day,dailyLimitUsed,nextCreationAt:dailyLimitUsed&&record?.startsAt?new Date(Date.parse(record.startsAt)+day!*TRIAL_DAY_MS).toISOString():null,slots:TRIAL_SLOTS.map(s=>({ ...s,unlocked:status==="active"&&!!day&&s.day<=day,used:!!record?.claims.some(c=>c.key===s.key),jobId:record?.claims.find(c=>c.key===s.key)?.jobId||null}))};
}
export async function readManagedTrialAccess(organizationId:string,db:Database=prisma,now=new Date()){
 const row=await db.job.findFirst({where:{id:trialRecordId(organizationId),organizationId,type:TRIAL_ACCESS_TYPE}});
 if(!row)return{...trialAccessState(null,false,null,now),record:null};
 const sub=await db.subscription.findUnique({where:{organizationId}}),record=readTrialAccess(row.payload);return{...trialAccessState(record,true,sub,now),record};
}
export async function pendingTrial(userId:string,db:Database=prisma){const row=await db.job.findFirst({where:{type:TRIAL_ACCESS_TYPE,payload:{path:["userId"],equals:userId}},orderBy:{createdAt:"desc"}});const trial=readTrialAccess(row?.payload);return row&&trial?{organizationId:row.organizationId,trial}:null;}
export async function createPendingTrialInTransaction(tx:Prisma.TransactionClient,input:{organizationId:string;userId:string}){
 const p:TrialRecord={version:2,days:5,userId:input.userId,state:"awaiting_card",claims:[]};
 const row=await tx.job.upsert({where:{id:trialRecordId(input.organizationId)},update:{},create:{id:trialRecordId(input.organizationId),organizationId:input.organizationId,type:TRIAL_ACCESS_TYPE,status:p.state,payload:p}});
 const trial=readTrialAccess(row.payload);if(!trial||trial.userId!==input.userId||row.organizationId!==input.organizationId||row.type!==TRIAL_ACCESS_TYPE)throw new TrialAccessError("Trial setup needs review.",409,"TRIAL_INVALID");return trial;
}
export async function activateTrialInTransaction(tx:Prisma.TransactionClient,input:{organizationId:string;userId:string;startsAt:Date;expiresAt?:Date;subscriptionId:string;plan:string}){
 await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "organizationId" = ${input.organizationId} FOR UPDATE`;
 const row=await tx.job.findFirst({where:{id:trialRecordId(input.organizationId),organizationId:input.organizationId,type:TRIAL_ACCESS_TYPE}}),previous=readTrialAccess(row?.payload);
 if(!previous||previous.userId!==input.userId)throw new TrialAccessError("Trial setup needs review.",409,"TRIAL_INVALID");
 if(previous.state!=="awaiting_card"){if(previous.subscriptionId!==input.subscriptionId)throw new TrialAccessError("This trial was already used.",409,"TRIAL_ALREADY_USED");return{activated:false,trial:previous};}
 const startsAt=input.startsAt.toISOString(),expiresAt=(input.expiresAt||new Date(input.startsAt.getTime()+5*TRIAL_DAY_MS)).toISOString();
 const trial=readTrialAccess({...previous,state:"active",startsAt,expiresAt,subscriptionId:input.subscriptionId,plan:input.plan});if(!trial)throw new TrialAccessError("The trial must last exactly five days.",409,"TRIAL_INVALID");
 await tx.job.update({where:{id:row!.id},data:{status:trial.state,payload:trial}});return{activated:true,trial};
}
export async function updateTrialStateInTransaction(tx:Prisma.TransactionClient,organizationId:string,state:"canceled"|"rejected"|"expired"){
 await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "organizationId" = ${organizationId} FOR UPDATE`;
 const row=await tx.job.findFirst({where:{id:trialRecordId(organizationId),organizationId,type:TRIAL_ACCESS_TYPE}});if(!row)return;
 const previous=readTrialAccess(row.payload);if(!previous)throw new TrialAccessError("Trial setup needs review.",409,"TRIAL_INVALID");await tx.job.update({where:{id:row.id},data:{status:state,payload:{...previous,state}}});
}
export async function markTrialConvertedInTransaction(tx:Prisma.TransactionClient,input:{organizationId:string;subscriptionId:string;invoiceId:string;convertedAt?:Date;allowReplacement?:boolean}){
 await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "organizationId" = ${input.organizationId} FOR UPDATE`;
 const row=await tx.job.findFirst({where:{id:trialRecordId(input.organizationId),organizationId:input.organizationId,type:TRIAL_ACCESS_TYPE}});if(!row)return{converted:false};const previous=readTrialAccess(row.payload);
 if(!previous||(!input.allowReplacement&&input.subscriptionId!==(previous.convertedSubscriptionId||previous.subscriptionId)))throw new TrialAccessError("The paid subscription does not match this trial.",409,"TRIAL_INVALID");
 if(previous.state==="converted"&&(previous.convertedSubscriptionId||previous.subscriptionId)===input.subscriptionId)return{converted:false};
 await tx.job.update({where:{id:row.id},data:{status:"converted",payload:{...previous,state:"converted",convertedSubscriptionId:input.subscriptionId,convertedAt:(input.convertedAt||new Date()).toISOString(),convertedInvoiceId:input.invoiceId}}});return{converted:true};
}
function denial(view:TrialPublicState):never{throw new TrialAccessError(view.status==="awaiting_card"?"Add a card and select your plan to start the five-day trial.":view.status==="active"?"Use your daily trial guide to create this sample.":"Your trial has ended or needs review. Existing saved work stays available.",403,view.status==="awaiting_card"?"TRIAL_CARD_REQUIRED":view.status==="active"?"TRIAL_GUIDE_REQUIRED":"TRIAL_EXPIRED");}
export async function reserveTrialSlotInTransaction(tx:Prisma.TransactionClient,input:{organizationId:string;kind:"image"|"reel"|"video"|"presenter";requestId:string;jobId:string;now?:Date}){
 await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "organizationId" = ${input.organizationId} FOR UPDATE`;
 const now=input.now||new Date();
 const view=await readManagedTrialAccess(input.organizationId,tx,now);if(!view.managed||view.paid)return{managed:false,slotKey:undefined,reused:false};
 const old=view.record?.claims.find(c=>c.jobId===input.jobId&&c.requestId===input.requestId);if(old)return{managed:true,slotKey:old.key,reused:true};
 if(view.status!=="active"||!view.record)denial(view);
 if(view.dailyLimitUsed)throw new TrialAccessError("Today's creation is already reserved. Continue that saved creation or return after the next unlock.",409,"TRIAL_DAILY_LIMIT");
 if(view.record.claims.some(c=>c.jobId===input.jobId||c.requestId===input.requestId))throw new TrialAccessError("This request already belongs to another trial sample.",409,"TRIAL_REQUEST_REUSED");
 const available=view.slots.find(s=>s.unlocked&&!s.used&&(input.kind==="image"?s.key.startsWith("image"):s.key===input.kind));
 if(!available)throw new TrialAccessError("This sample is not unlocked or has already been used.",409,"TRIAL_SLOT_UNAVAILABLE");
 const next:TrialRecord={...view.record,claims:[...view.record.claims,{key:available.key,requestId:input.requestId,jobId:input.jobId,reservedAt:now.toISOString(),dayUsed:view.day!}]};
 await tx.job.update({where:{id:trialRecordId(input.organizationId)},data:{payload:next}});return{managed:true,slotKey:available.key,reused:false};
}
export async function assertTrialParentRecoveryAccess(organizationId:string,parentId:string,db:Database=prisma,now=new Date(),jobId?:string){
 const view=await readManagedTrialAccess(organizationId,db,now);if(!view.managed||view.paid)return;
 const reserved=view.record?.claims.find(c=>c.jobId===parentId);if(!reserved)denial(view);
 const parent=await db.job.findFirst({where:{id:parentId,organizationId,type:reserved.key==="video"?"RUNWAY_VIDEO":"EXTRA_CREATION"}});
 const payload=parent?.payload as {trialSlotKey?:string;campaignId?:string;requestId?:string;trialAccessId?:string;extraKind?:string;mode?:string}|undefined;
 const expected=reserved.key==="video"?40:reserved.key==="presenter"?30:3;
 const paid=await db.creditLedger.findFirst({where:{organizationId,referenceId:parentId,delta:-expected,reason:reserved.key==="video"?"trial_video":reserved.key==="presenter"?"extra_presenter":reserved.key==="reel"?"extra_reel":"extra_ad"}});
 const refunded=await db.creditLedger.findFirst({where:{organizationId,referenceId:parentId,delta:{gte:expected},reason:{in:["extra_presenter_refund","extra_ad_refund","extra_reel_refund","video_scene_refund"]}}});
 if(!parent||!paid||refunded||(reserved.key==="video"?payload?.mode!=="trial_sample":payload?.extraKind!==(reserved.key==="presenter"?"presenter":reserved.key==="reel"?"reel":"ad"))||payload?.trialSlotKey!==reserved.key||payload.trialAccessId!==trialRecordId(organizationId))denial(view);
 if(jobId&&jobId!==parentId){const child=await db.job.findFirst({where:{id:jobId,organizationId,type:{in:["CREATE_EVERYTHING","GENERATE_IMAGE","EXTRA_PRESENTER_STAGE"]}}});const p=child?.payload as {extraCreationId?:string;parentId?:string;campaignId?:string}|undefined;if(!child||(p?.extraCreationId||p?.parentId)!==parentId||child.type!=="EXTRA_PRESENTER_STAGE"&&p?.campaignId!==payload.campaignId)denial(view);}
}
export async function assertTrialGenerationAccess(organizationId:string,db:Database=prisma,now=new Date(),context?:{parentId?:string;jobId?:string}){
 const view=await readManagedTrialAccess(organizationId,db,now);if(!view.managed||view.paid)return;if(context?.parentId)return assertTrialParentRecoveryAccess(organizationId,context.parentId,db,now,context.jobId);denial(view);
}
