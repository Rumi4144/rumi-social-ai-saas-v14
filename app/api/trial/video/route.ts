import { NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { tenantContext } from "@/lib/auth/context";
import { apiError } from "@/lib/http/errors";
import { readManagedTrialAccess, reserveTrialSlotInTransaction, assertTrialParentRecoveryAccess, trialRecordId, TrialAccessError } from "@/lib/billing/trial";
import { trialImageEligible, trialSourceImage } from "@/lib/billing/trial-video-sources";
import { createVideoTask, runwayConfigured, runwayModel, RunwayError } from "@/lib/video/runway";
import { failVideo, refreshVideo, videoSummary } from "@/lib/video/jobs";
import { videoMotionPrompt } from "@/lib/video/clips";
export const maxDuration=60;
const schema=z.object({requestId:z.string().uuid(),assetId:z.string().min(1).max(150),prompt:z.string().trim().min(10).max(1000),consent:z.literal(true)}).strict();
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const fingerprint=(p:{assetId:string;prompt:string})=>createHash("sha256").update(JSON.stringify([p.assetId,p.prompt])).digest("hex");
const mode=(payload:unknown)=>(payload as {mode?:string}|null)?.mode==="trial_sample";
export async function POST(req:Request){try{
 const ctx=await tenantContext();if(ctx.role==="viewer")return reply({error:"Your workspace role cannot generate videos."},403);
 if(req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Request origin is not allowed."},403);
 const p=schema.parse(await req.json()),fp=fingerprint(p);
 const prior=await prisma.job.findFirst({where:{id:p.requestId,organizationId:ctx.organizationId,type:"RUNWAY_VIDEO"}});
 if(prior){if(!mode(prior.payload)||(prior.payload as {fingerprint?:string}).fingerprint!==fp)return reply({error:"This request belongs to another saved video."},409);if(!["failed","succeeded"].includes(prior.status))await assertTrialParentRecoveryAccess(ctx.organizationId,prior.id);return reply({job:videoSummary(prior)});}
 const trial=await readManagedTrialAccess(ctx.organizationId);if(!trial.managed||trial.paid)throw new TrialAccessError("Use your paid creative studio for new videos.");
 if(trial.status!=="active"||!trial.slots.find(s=>s.key==="video"&&s.unlocked&&!s.used)||trial.dailyLimitUsed)throw new TrialAccessError("The five-second video unlocks on day four. Continue today's saved creation or return at your next unlock.",403,"TRIAL_SLOT_UNAVAILABLE");
 if(!runwayConfigured())return reply({error:"Trial video generation is not connected yet. No credits were charged."},503);
 const asset=await prisma.mediaAsset.findFirst({where:{id:p.assetId,organizationId:ctx.organizationId,status:"ready",kind:{in:["ai_image","social_creative"]}}});
 if(!asset||!trialImageEligible(asset))return reply({error:"Choose a ready, reviewed image from your own workspace."},404);
 if(asset.campaignId&&!await prisma.campaign.findFirst({where:{id:asset.campaignId,brand:{organizationId:ctx.organizationId}}}))return reply({error:"Source image not found in this workspace."},404);
 const imageUrl=await trialSourceImage(asset.url!);
 const payload={mode:"trial_sample",requestId:p.requestId,fingerprint:fp,trialAccessId:trialRecordId(ctx.organizationId),trialSlotKey:"video",prompt:videoMotionPrompt(p.prompt),duration:5 as const,ratio:"720:1280" as const,model:runwayModel(),cost:40,assetId:asset.id,...(asset.campaignId?{campaignId:asset.campaignId}:{})};
 const reserved=await prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  const existing=await tx.job.findFirst({where:{id:p.requestId,organizationId:ctx.organizationId,type:"RUNWAY_VIDEO"}});if(existing){if(!mode(existing.payload)||(existing.payload as {fingerprint?:string}).fingerprint!==fp)throw new TrialAccessError("This request belongs to another video.",409);return{job:existing,reused:true};}
  const quota=await reserveTrialSlotInTransaction(tx,{organizationId:ctx.organizationId,kind:"video",requestId:p.requestId,jobId:p.requestId});if(!quota.managed)throw new TrialAccessError("This endpoint is reserved for the guided trial.");
  const current=await tx.mediaAsset.findFirst({where:{id:p.assetId,organizationId:ctx.organizationId,status:"ready",kind:{in:["ai_image","social_creative"]}}});if(!current||current.url!==asset.url||!trialImageEligible(current))throw new TrialAccessError("The source image changed. Choose it again.",409);
  const job=await tx.job.create({data:{id:p.requestId,organizationId:ctx.organizationId,type:"RUNWAY_VIDEO",status:"starting",payload}});
  const spent=await tx.subscription.updateMany({where:{organizationId:ctx.organizationId,status:"trialing",credits:{gte:40}},data:{credits:{decrement:40}}});if(!spent.count)throw new TrialAccessError("Forty available trial credits are needed for this video.",402);
  const sub=await tx.subscription.findUniqueOrThrow({where:{organizationId:ctx.organizationId}});await tx.creditLedger.create({data:{organizationId:ctx.organizationId,delta:-40,balanceAfter:sub.credits,reason:"trial_video",referenceId:job.id}});return{job,reused:false};
 });
 if(reserved.reused)return reply({job:videoSummary(reserved.job)});
 let taskId:string|undefined;
 try{const task=await createVideoTask({imageUrl,...payload});taskId=task.id;console.info("TRIAL_VIDEO_TASK_CREATED",JSON.stringify({jobId:reserved.job.id,taskId}));const job=await prisma.job.update({where:{id:reserved.job.id},data:{status:"running",progress:1,payload:{...payload,taskId}}});return reply({job:videoSummary(job)},202);}
 catch(error){if(taskId)await prisma.job.update({where:{id:reserved.job.id},data:{status:"running",payload:{...payload,taskId},error:"Saving the confirmed video was delayed. Resume this same request."}});else if(error instanceof RunwayError&&error.status<500)await failVideo(reserved.job,`${error.message} Your Rumi credits were returned.`);else await prisma.job.update({where:{id:reserved.job.id},data:{status:"uncertain",error:"The service has not confirmed this video. Resume this saved request; do not order another."}});return reply({job:videoSummary(await prisma.job.findUniqueOrThrow({where:{id:reserved.job.id}}))});}
}catch(error){if(error instanceof TrialAccessError)return reply({error:error.message,code:error.code},error.status);if(error instanceof z.ZodError)return reply({error:"Choose a saved source image, add a motion prompt and confirm the five-second video."},400);if((error as {code?:string})?.code==="P2002")return reply({error:"This request is already starting. Resume its saved video."},409);return apiError(error,"Could not start this trial video. Existing requests remain saved.");}}
export async function GET(req:Request){try{const ctx=await tenantContext(),id=new URL(req.url).searchParams.get("jobId");if(id){const job=await prisma.job.findFirst({where:{id,organizationId:ctx.organizationId,type:"RUNWAY_VIDEO"}});if(!job||!mode(job.payload))return reply({error:"Trial video not found."},404);if(!["failed","succeeded"].includes(job.status))await assertTrialParentRecoveryAccess(ctx.organizationId,job.id);return reply({job:videoSummary(await refreshVideo(job))});}const jobs=await prisma.job.findMany({where:{organizationId:ctx.organizationId,type:"RUNWAY_VIDEO",payload:{path:["mode"],equals:"trial_sample"}},orderBy:{createdAt:"desc"},take:10});return reply({jobs:jobs.map(videoSummary),configured:runwayConfigured()});}catch(error){return apiError(error,"Could not load the saved trial video.");}}
