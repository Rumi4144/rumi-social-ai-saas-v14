import { assertTrialParentRecoveryAccess } from "@/lib/billing/trial";
import type { ContentItem, Job } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { labQuote, labSubmit, LabProviderError, type LabMedia } from "@/lib/ai-lab/providers";
import { uploadPresenterImage } from "@/lib/ai-lab/presenter-media";
import { LabPriceLimitError } from "@/lib/ai-lab/catalog";
import { labRefresh, type LabPayload } from "@/lib/ai-lab/jobs";
import { DEFAULT_PRESENTER_DIRECTION } from "@/lib/presenter/speech-text";
import { presenterChoices } from "./catalog";
import { presenterMultiShotConcept } from "@/lib/presenter/plan";
import { startPresenter, type PresenterPayload } from "@/lib/presenter/jobs";
import { refreshVideo } from "@/lib/video/jobs";
import { runwayConfigured, validImage } from "@/lib/video/runway";
import type { ExtraManifest } from "./types";
import { WeeklyError } from "@/lib/weekly/service";

type PresenterStagePayload = LabPayload & { presenterMedia?: LabMedia; presenterMediaVersion?: string };
function providerImageUrl(value:string|null|undefined){
  if(!value)return false;
  try{const url=new URL(value);return url.protocol==="https:"&&!url.username&&!url.password&&!url.port;}catch{return false;}
}
async function uploadedPresenterImage(parent:Job,p:ExtraManifest,legacyImage:string){
  // Legacy paid requests continue to use their existing public Alex/Morgan URL.
  if(!p.characterImage)return {image:legacyImage,version:undefined};
  const id=`${parent.id}-presenter-image`,kind="extra_presenter_input";
  const existing=await prisma.mediaAsset.findFirst({where:{id,organizationId:parent.organizationId,kind}});
  if(existing){
    if(existing.status!=="ready"||!providerImageUrl(existing.url))throw new Error("Saved presenter upload is unavailable");
    const uploadedAt=(existing.metadata as {uploadedAt?:string}|null)?.uploadedAt || existing.createdAt.toISOString();
    if(Date.now()-Date.parse(uploadedAt)<5*86400000)return {image:existing.url!,version:uploadedAt};
    // A claimed/paid video stage owns its exact reference. Queued stages may
    // refresh their transfer but must reprice and persist it before claiming.
    const video=await prisma.job.findFirst({where:{id:`${parent.id}-video`,organizationId:parent.organizationId,type:"EXTRA_PRESENTER_STAGE"}});
    if(video&&video.status!=="queued")return {image:existing.url!,version:uploadedAt};
  }
  // Uploads do not purchase generation. If upload/persistence is interrupted,
  // retry only this transfer; no video quote or paid video task has started.
  const url=await uploadPresenterImage(p.characterImage);
  if(!providerImageUrl(url))throw new Error("Presenter upload address unavailable");
  const metadata={kind:"image",contentType:"image/jpeg",source:"extra_presenter",parentId:parent.id,uploadedAt:new Date().toISOString(),...(p.presenterId?{presenterId:p.presenterId}:{})};
  const saved=await prisma.mediaAsset.upsert({where:{id},update:existing?{url,metadata}:{},create:{id,organizationId:parent.organizationId,campaignId:p.campaignId,kind,provider:"wavespeed",status:"ready",url,metadata}});
  if(saved.organizationId!==parent.organizationId||saved.kind!==kind||saved.status!=="ready"||!providerImageUrl(saved.url))throw new Error("Saved presenter upload is unavailable");
  return {image:saved.url!,version:(saved.metadata as {uploadedAt?:string}|null)?.uploadedAt || saved.createdAt.toISOString()};
}

// Every paid stage is claimed durably before submission. A timeout never creates
// a fresh task: retain the claim for Admin reconciliation instead of repurchasing.
async function stage(parent: Job, name: "speech" | "video", input: LabPayload, media?: LabMedia, mediaVersion?:string) {
  const id=`${parent.id}-${name}`;
  let job=await prisma.job.findFirst({where:{id,organizationId:parent.organizationId,type:"EXTRA_PRESENTER_STAGE"}});
  if(!job){
    // Quotes are read-only. Reject over-budget work before any paid submission.
    const price=await labQuote(input,media);
    if(price>(name==="speech"?0.1:1))throw new WeeklyError("This script exceeds the presenter allowance. No further generation was started.",409);
    await prisma.job.upsert({where:{id},update:{},create:{id,organizationId:parent.organizationId,type:"EXTRA_PRESENTER_STAGE",status:"queued",payload:{...input,estimateUsd:price,parentId:parent.id,...(media?{presenterMedia:media}:{}),...(mediaVersion?{presenterMediaVersion:mediaVersion}:{})} as any}});
    job=await prisma.job.findUniqueOrThrow({where:{id}});
  }
  if(job.status==="queued"&&name==="video"&&media&&mediaVersion){
    const saved=job.payload as unknown as PresenterStagePayload;
    if(saved.presenterMediaVersion!==mediaVersion||saved.presenterMedia?.image!==media.image){
      // Repricing and transfer persistence are read-only/non-generation work.
      // A failed quote or save leaves this stage queued for safe recovery.
      let price:number;
      try{price=await labQuote(saved,media);}catch(error){
        if(error instanceof LabPriceLimitError)throw new Error("The refreshed video quote needs a closer look.");
        throw error;
      }
      if(price>1)throw new Error("The refreshed video quote needs a closer look.");
      const changed=await prisma.job.updateMany({where:{id,organizationId:parent.organizationId,status:"queued"},data:{payload:{...saved,estimateUsd:price,presenterMedia:media,presenterMediaVersion:mediaVersion} as any}});
      if(!changed.count)return prisma.job.findUniqueOrThrow({where:{id}});
      job=await prisma.job.findUniqueOrThrow({where:{id}});
    }
  }
  if(job.status==="queued"){
    const expectedVersion=(job.payload as unknown as PresenterStagePayload).presenterMediaVersion;
    const claimed=await prisma.job.updateMany({where:{id,organizationId:parent.organizationId,status:"queued",...(expectedVersion?{payload:{path:["presenterMediaVersion"],equals:expectedVersion}}:{})},data:{status:"starting"}});
    if(!claimed.count)return prisma.job.findUniqueOrThrow({where:{id}});
    try{
      const task=await labSubmit(job.payload as unknown as LabPayload,(job.payload as unknown as PresenterStagePayload).presenterMedia || media);
      // Separate the provider response from persistence. If saving fails, the
      // original starting claim remains and is never submitted a second time.
      try { job=await prisma.job.update({where:{id},data:{status:"running",progress:10,payload:{...(job.payload as object),...task} as any}}); }
      catch { return prisma.job.findUniqueOrThrow({where:{id}}); }
    }catch(error){
      const definitive=error instanceof LabProviderError && error.definitive;
      job=await prisma.job.update({where:{id},data:{status:definitive?"failed":"unknown",error:definitive?"The presenter service could not accept this request.":"The service has not confirmed this request. Contact support before another attempt."}});
    }
  }
  return labRefresh(job);
}
async function refund(parent:Job,message:string){
  await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "organizationId" = ${parent.organizationId} FOR UPDATE`;
    const claimed=await tx.job.updateMany({where:{id:parent.id,organizationId:parent.organizationId,type:"EXTRA_CREATION",status:{in:["queued","running","attention","processing"]}},data:{status:"failed",error:`${message} Your presenter credits were returned.`}});
    if(!claimed.count)return;
    const paid=await tx.creditLedger.findFirst({where:{organizationId:parent.organizationId,referenceId:parent.id,reason:"extra_presenter",delta:{lt:0}}});
    if(!paid)throw new Error("Presenter payment record not found");
    const sub=await tx.subscription.update({where:{organizationId:parent.organizationId},data:{credits:{increment:-paid.delta}}});
    await tx.creditLedger.create({data:{organizationId:parent.organizationId,delta:-paid.delta,balanceAfter:sub.credits,reason:"extra_presenter_refund",referenceId:parent.id}});
  });
}
async function advanceMultiShot(parent:Job,p:ExtraManifest,item:ContentItem,choice:typeof presenterChoices[keyof typeof presenterChoices]){
  if(!runwayConfigured()){await refund(parent,"Multi-shot video generation is unavailable.");return;}
  const productImage=p.productImage||"";
  if(!validImage(productImage)){await refund(parent,"The saved product photo is no longer available.");return;}
  const id=`${parent.id}-multi-shot`;
  let video=await prisma.job.findFirst({where:{id,organizationId:parent.organizationId,type:"RUNWAY_VIDEO"}});
  if(!video){
    let characterImage=p.characterImage||"";
    if(!characterImage){
      const base=new URL(process.env.NEXT_PUBLIC_APP_URL||"https://rumisocialai.com");
      if(base.protocol!=="https:"||base.username||base.password){await refund(parent,"The presenter image host is unavailable.");return;}
      characterImage=new URL(choice.image,base).href;
    }
    const payload:PresenterPayload={mode:"presenter",stage:"presenter",prompt:presenterMultiShotConcept(p.brief,p.delivery||"natural",15),duration:15,ratio:"720:1280",model:"product_ugc",cost:0,campaignId:p.campaignId,contentItemId:item.id,productImage,productInfo:p.productName||"Guitar",characterImage};
    video=await prisma.job.create({data:{id,organizationId:parent.organizationId,type:"RUNWAY_VIDEO",status:"starting",payload:payload as any}});
    const started=await startPresenter(video,characterImage);
    video=started.payload && typeof started.payload==="object" ? await prisma.job.update({where:{id:started.id},data:{payload:{...(started.payload as object),productImage:""} as any}}) : started;
  }else if(["running","saving"].includes(video.status)){
    video=await refreshVideo(video);
  }
  if(video.status==="failed"){await refund(parent,"Runway could not generate the multi-shot video.");return;}
  if(["uncertain","starting"].includes(video.status)){
    await prisma.job.updateMany({where:{id:parent.id,organizationId:parent.organizationId,status:{in:["queued","running","attention","processing"]}},data:{status:"attention",error:"The video service has not confirmed this request. Your credits are reserved while it is reviewed; do not submit it again."}});
    return;
  }
  if(video.status==="succeeded"){
    const asset=await prisma.mediaAsset.findFirst({where:{id:video.id,organizationId:parent.organizationId,campaignId:p.campaignId,contentItemId:item.id,kind:"campaign_video",status:"ready"}});
    if(!asset?.url)throw new Error("Multi-shot video output is not ready");
    await prisma.$transaction(async tx=>{
      const done=await tx.job.updateMany({where:{id:parent.id,organizationId:parent.organizationId,status:{in:["queued","running","attention","processing"]}},data:{status:"succeeded",progress:100,error:null}});
      if(!done.count)return;
      await tx.contentItem.updateMany({where:{id:item.id,campaignId:p.campaignId,status:"draft"},data:{mediaUrl:`/api/video/media/${asset.id}`}});
      await tx.campaign.updateMany({where:{id:p.campaignId,status:"generating"},data:{status:"ready"}});
    });
    return;
  }
  await prisma.job.updateMany({where:{id:parent.id,organizationId:parent.organizationId,status:{in:["queued","running","attention","processing"]}},data:{status:"running",progress:Math.max(parent.progress,video.progress||10),error:null}});
}
export async function advancePresenter(organizationId:string,id:string){
  const parent=await prisma.job.findFirst({where:{id,organizationId,type:"EXTRA_CREATION"}});
  if(!parent)throw new WeeklyError("Creation not found in this workspace.",404);
  const p=parent.payload as unknown as ExtraManifest;
  if(p.extraKind!=="presenter" || ["failed","succeeded"].includes(parent.status))return;
  await assertTrialParentRecoveryAccess(organizationId,id);
  const mapping=(parent.result as {items?:Array<{contentItemId:string}>}|null)?.items?.[0];
  const item=mapping && await prisma.contentItem.findFirst({where:{id:mapping.contentItemId,campaignId:p.campaignId,campaign:{brand:{organizationId}}}});
  if(!item)throw new WeeklyError("The presenter’s draft could not be found.",409);
  await prisma.job.updateMany({where:{id,organizationId,status:"processing",updatedAt:{lt:new Date(Date.now()-180000)}},data:{status:"running"}});
  const lease=await prisma.job.updateMany({where:{id,organizationId,status:{in:["queued","running","attention"]}},data:{status:"processing"}});
  if(!lease.count)return;
  const choice=presenterChoices[p.presenter || "alex"];
  if(p.multiShot){await advanceMultiShot(parent,p,item,choice);return;}
  let current:Job;
  try{
    current=await stage(parent,"speech",{model:"speech",prompt:p.brief,voiceId:choice.voice,voiceSpeed:1,voiceEmotion:"neutral",estimateUsd:0.1});
    if(current.status==="succeeded"){
      const audio=await prisma.mediaAsset.findFirst({where:{id:current.id,organizationId,kind:"ai_lab_input",status:"ready"}});
      if(!audio?.url)throw new Error("Saved speech missing");
      // The host is controlled by deployment configuration, never a customer URL.
      const base=new URL(process.env.NEXT_PUBLIC_APP_URL || "https://rumisocialai.com");
      if(base.protocol!=="https:" || base.username || base.password)throw new Error("Presenter image host unavailable");
      const reference=await uploadedPresenterImage(parent,p,new URL(choice.image,base).href);
      current=await stage(parent,"video",{model:"infinitetalk",prompt:DEFAULT_PRESENTER_DIRECTION,campaignId:p.campaignId,contentItemId:item.id,estimateUsd:1},{image:reference.image,audio:audio.url},reference.version);
    }
  }catch(error){
    if(error instanceof WeeklyError || error instanceof LabPriceLimitError){await refund(parent,"This script exceeds the presenter allowance.");return;}
    // Quotes, polling and saving may fail without a new paid request. Resume
    // this parent later; no child is reset or removed.
    await prisma.job.updateMany({where:{id,organizationId,status:{in:["queued","running","attention","processing"]}},data:{status:"attention",error:"Preparation is delayed. Resume this saved creation to check it again without paying twice."}});
    return;
  }
  if(current.status==="failed"){await refund(parent,"The presenter could not be completed.");return;}
  if(current.status==="unknown" || current.status==="starting" && Date.now()-current.updatedAt.getTime()>180000){
    await prisma.job.updateMany({where:{id,organizationId,status:{in:["queued","running","attention","processing"]}},data:{status:"attention",error:"The service has not confirmed this request. Your saved request and credits are reserved for a closer look; no duplicate video will be ordered. Contact support if this continues."}});return;
  }
  if(current.id===`${id}-video` && current.status==="succeeded"){
    await prisma.$transaction(async tx=>{
      const asset=await tx.mediaAsset.findFirst({where:{id:current.id,organizationId,campaignId:p.campaignId,contentItemId:item.id,kind:"campaign_video",status:"ready"}});
      if(!asset?.url || (asset.metadata as {contentType?:string}|null)?.contentType!=="video/mp4")throw new Error("Presenter output is not ready");
      const claimed=await tx.job.updateMany({where:{id,organizationId,status:{in:["queued","running","attention","processing"]}},data:{status:"succeeded",progress:100,error:null}});
      if(!claimed.count)return;
      const changed=await tx.contentItem.updateMany({where:{id:item.id,campaignId:p.campaignId,status:"draft",mediaUrl:null},data:{mediaUrl:`/api/video/media/${asset.id}`}});
      if(!changed.count)throw new Error("Presenter draft changed before completion");
    });
  }else await prisma.job.updateMany({where:{id,organizationId,status:{in:["queued","running","attention","processing"]}},data:{status:"running",progress:current.id.endsWith("-video")?60:20,error:null}});
}
