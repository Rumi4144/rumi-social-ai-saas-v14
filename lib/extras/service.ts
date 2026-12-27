import { readManagedTrialAccess, reserveTrialSlotInTransaction, trialRecordId, assertTrialGenerationAccess, TrialAccessError } from "@/lib/billing/trial";
import { resolvePresenterSelection, assertPresenterAccess, assertCustomPresenterAccess } from "@/lib/presenter/catalog";
import { accessRecordId, readAccess, creationPackageSpec } from "@/lib/billing/admin-access";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { brandSources, savedPackCards, WeeklyError } from "@/lib/weekly/service";
import { manifestOf, photoGroups } from "@/lib/weekly/plan";
import { newYorkToday } from "@/lib/campaign/content-plan";
import { nextWeeklyLayout } from "@/lib/weekly/layout-rotation";
import { extraOptions, MULTISHOT_PRESENTER_CREDITS } from "./catalog";
import { runwayConfigured, validImage } from "@/lib/video/runway";
import type { ExtraManifest, ExtraRequest, ExtrasResponse, ExtraSummary } from "./types";
import { labConfigured } from "@/lib/ai-lab/catalog";
import type { WeeklySlot } from "@/lib/weekly/types";

type Context = { organizationId: string; role: string; userId: string };
export function extraId(org: string, requestId: string) { return `extra-${createHash("sha256").update(JSON.stringify([org, requestId])).digest("hex").slice(0,40)}`; }
export function extraFingerprint(input: ExtraRequest) {
  const legacy=[input.brandId,input.kind,input.brief.trim(),input.productId||"",input.productImage||"",input.productName||"",input.multiShot===true,input.kind==="presenter"?input.presenter||"alex":""];
  const customPresenter=input.characterImage||"";
  const delivery=input.delivery||"natural";
  const previousInput=customPresenter||delivery!=="natural"?[...legacy,customPresenter,delivery]:legacy;
  const fingerprintInput=input.presenterId?[...previousInput,input.presenterId]:previousInput;
  return createHash("sha256").update(JSON.stringify(fingerprintInput)).digest("hex");
}
export function extrasConfigured() {
  const images = Boolean(process.env.OPENAI_API_KEY && process.env.BLOB_READ_WRITE_TOKEN && process.env.WORKER_SECRET);
  return {ad: images, reel: images, presenter: labConfigured("infinitetalk")};
}
export async function extraSummary(ctx: Context, id: string): Promise<ExtraSummary> {
  const record = await prisma.job.findFirst({where:{id, organizationId:ctx.organizationId,type:"EXTRA_CREATION"}});
  if (!record) throw new WeeklyError("Creation not found in this workspace.",404);
  const p = record.payload as unknown as ExtraManifest;
  const {output, preparationJobs} = await savedPackCards(ctx,record,{id:p.brandId},p.weekStart);
  const pending = preparationJobs.filter(j=>["queued","running"].includes(j.status));
  const failure = preparationJobs.some(j=>j.status === "failed" || (j.result as {needsReview?:boolean}|null)?.needsReview);
  const item = output[0] || null;
  return {id:record.id,kind:p.extraKind,title:p.extraKind === "presenter" ? p.multiShot ? `Multi-shot demo · ${p.productName || "saved product"}` : "Talking presenter" : p.brief,createdAt:record.createdAt.toISOString(),status:item?.isReady ? "ready" : record.status,error:record.error || (failure ? "This creation needs a closer look. Its saved work is preserved." : null),nextJobId:pending.find(j=>j.status === "queued")?.id || null,pendingJobs:pending.length,item};
}
export async function extrasView(ctx: Context): Promise<ExtrasResponse> {
  const [brands,sub,records] = await Promise.all([
    prisma.brand.findMany({where:{organizationId:ctx.organizationId},include:{products:true},orderBy:{createdAt:"asc"}}),
    prisma.subscription.findUnique({where:{organizationId:ctx.organizationId}}),
    prisma.job.findMany({where:{organizationId:ctx.organizationId,type:"EXTRA_CREATION"},orderBy:{createdAt:"desc"},take:30,select:{id:true}}),
  ]);
  const access=readAccess((await prisma.job.findFirst({where:{id:accessRecordId(ctx.organizationId),organizationId:ctx.organizationId,type:"ADMIN_CREATION_ACCESS"}}))?.payload);
  const spec=creationPackageSpec(sub,access);
  const trial=await readManagedTrialAccess(ctx.organizationId);
  const trialReason=trial.managed&&!trial.paid&&(trial.status!=="active"||trial.dailyLimitUsed)?"Open your trial guide to see the next daily unlock.":null;
  const reason=trialReason || (ctx.role === "viewer" ? "Your access is read-only." : !spec.canGenerate ? spec.blockReason : !brands.length ? "Finish setting up your business first." : null);
  const {record:_trialRecord,...trialState}=trial;
  return {trial:trialState,organizationId:ctx.organizationId,canManage:ctx.role!=="viewer",availableCredits:sub?.credits || 0,canCreate:!reason,reason,multiShotConfigured:runwayConfigured(),configured:extrasConfigured(),brands:await Promise.all(brands.map(async b=>{const groups=photoGroups(await brandSources(ctx.organizationId,b));return{id:b.id,name:b.name,products:b.products.filter(p=>p.imageUrl && p.sourceUrl).map(p=>({id:p.id,name:p.name,imageUrl:p.imageUrl!,reelAvailable:groups.some(g=>g[0].sourceUrl===p.sourceUrl && g.length>=3)}))};})),extras:await Promise.all(records.map(r=>extraSummary(ctx,r.id)))};
}
export async function prepareExtra(ctx: Context,input: ExtraRequest) {
  if(ctx.role==="viewer")throw new WeeklyError("Your access is read-only.",403);
  const id=extraId(ctx.organizationId,input.requestId), fingerprint=extraFingerprint(input), option=extraOptions[input.kind], credits=input.kind==="presenter"&&input.multiShot?MULTISHOT_PRESENTER_CREDITS:option.credits;
  const previous=await prisma.job.findFirst({where:{id,organizationId:ctx.organizationId,type:"EXTRA_CREATION"}});
  if(previous){if((previous.payload as unknown as ExtraManifest).fingerprint!==fingerprint)throw new WeeklyError("This request already belongs to another creation. Start a new creation instead.",409);return{id,reused:true};}
  const trial=await readManagedTrialAccess(ctx.organizationId);
  if(trial.managed&&!trial.paid){if(trial.status!=="active")await assertTrialGenerationAccess(ctx.organizationId);if(input.multiShot||input.characterImage)throw new TrialAccessError("Your trial includes a basic catalog presenter, not custom photos or premium demos.");}
  if(input.expectedCredits!==credits)throw new WeeklyError("The cost changed. Review the current credit total.",409);
  if(input.kind==="presenter"&&input.multiShot&&!runwayConfigured())throw new WeeklyError("Multi-shot video generation is not connected yet. No credits were charged.",503);
  if(!extrasConfigured()[input.kind]&&!(input.kind==="presenter"&&input.multiShot&&runwayConfigured()))throw new WeeklyError("This option is not available yet. No credits were charged.",503);
  const brand=await prisma.brand.findFirst({where:{id:input.brandId,organizationId:ctx.organizationId},include:{products:true}});
  if(!brand)throw new WeeklyError("Business not found in this workspace.",404);
  const product=input.productId ? brand.products.find(p=>p.id===input.productId && p.imageUrl && p.sourceUrl) : undefined;
  if(input.productId && !product)throw new WeeklyError("Choose a saved product from this business.",400);
  if(input.kind==="presenter"&&input.multiShot&&!product&&!input.productImage)throw new WeeklyError("Choose a saved product photo or upload one.",400);
  if(input.productImage&&!validImage(input.productImage))throw new WeeklyError("Use a valid HTTPS product image or prepared JPEG photo.",400);
  if(input.characterImage&&(input.kind!=="presenter"||!validImage(input.characterImage)))throw new WeeklyError("Choose a valid presenter from the gallery.",400);
  if(input.kind==="presenter"&&input.multiShot&&!input.productId&&(!input.productImage||!input.productName?.trim()))throw new WeeklyError("Upload a product photo and enter the product name.",400);
  const photos=product ? (await brandSources(ctx.organizationId,brand)).filter(p=>p.sourceUrl===product.sourceUrl && p.productName===product.name) : [];
  if(input.kind==="reel" && product && !photoGroups(photos).some(g=>g.length>=3))throw new WeeklyError("This product needs three saved photos for a reel. Choose a business scene, or ask your workspace owner to import its gallery.",409);
  // Decode and compare uploads before taking the credit-row lock; repeat tier authorization inside it.
  const presenterSub=input.kind==="presenter" ? await prisma.subscription.findUnique({where:{organizationId:ctx.organizationId},select:{plan:true,status:true}}) : null;
  const selected=input.kind==="presenter" ? await resolvePresenterSelection({organizationId:ctx.organizationId,plan:presenterSub?.plan,status:presenterSub?.status,presenterId:input.presenterId || (!input.characterImage ? input.presenter || "alex" : undefined),characterImage:input.characterImage}) : {};
  return prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "organizationId" = ${ctx.organizationId} FOR UPDATE`;
    const existing=await tx.job.findFirst({where:{id,organizationId:ctx.organizationId,type:"EXTRA_CREATION"}});
    if(existing){if((existing.payload as unknown as ExtraManifest).fingerprint!==fingerprint)throw new WeeklyError("This request already belongs to another creation.",409);return{id,reused:true};}
    const trialReservation=await reserveTrialSlotInTransaction(tx,{organizationId:ctx.organizationId,kind:input.kind==="ad"?"image":input.kind,requestId:input.requestId,jobId:id});
    if(trialReservation.managed&&(input.multiShot||input.characterImage))throw new TrialAccessError("Use the basic catalog presenter in your trial guide.");
    const sub=await tx.subscription.findUnique({where:{organizationId:ctx.organizationId}});
    const access=readAccess((await tx.job.findFirst({where:{id:accessRecordId(ctx.organizationId),organizationId:ctx.organizationId,type:"ADMIN_CREATION_ACCESS"}}))?.payload);
    const spec=creationPackageSpec(sub,access);
    if(!spec.canGenerate)throw new WeeklyError(spec.blockReason || "An active plan or trial is needed to create extras.",402);
    // Require the complete advertised cost, including the later reel export.
    if(selected.presenterId)assertPresenterAccess({organizationId:ctx.organizationId,plan:sub?.plan,status:sub?.status},selected.presenterId);
    else if(input.kind==="presenter"&&selected.characterImage)assertCustomPresenterAccess({organizationId:ctx.organizationId,plan:sub?.plan,status:sub?.status});
    if(!sub || sub.credits<credits)throw new WeeklyError(`You need ${credits} available Rumi credits for this creation.`,402);
    const history=await tx.job.findMany({where:{organizationId:ctx.organizationId,type:{in:["WEEKLY_PACK","EXTRA_CREATION"]}},orderBy:{createdAt:"asc"},select:{payload:true}});
    const layouts=history.flatMap(row=>{const p=manifestOf(row.payload);return p?.brandId===brand.id ? p.slots.map(s=>s.layout):[];});
    const today=newYorkToday(), generationJobId=`${id}-generate`;
    const campaign=await tx.campaign.create({data:{brandId:brand.id,title:`Extra ${input.multiShot?"Multi-shot demo":option.label} · ${today}`,goal:"awareness",status:input.kind==="presenter"&&!input.multiShot?"ready":"generating"}});
    const slot:WeeklySlot={key:`${id}-slot`,day:1,date:today,kind:input.kind==="ad"?"image":input.kind==="reel"?"motion_reel":"ai_video",topic:input.brief.trim(),layout:nextWeeklyLayout(id,layouts,[],[]),...(input.kind==="reel"?{reelPhotoSource:product?"website" as const:"ai" as const}:{}),...(product?{sourceUrl:product.sourceUrl!,sourceImageUrl:product.imageUrl!,productName:product.name} :input.productImage?{productName:input.productName!.trim()}:{})};
    const prep=input.kind==="presenter"?credits:extraOptions.ad.credits;
    const manifest:ExtraManifest={version:1,...(trialReservation.managed?{trialSlotKey:trialReservation.slotKey,trialAccessId:trialRecordId(ctx.organizationId)}:{}),extraKind:input.kind,fingerprint,brief:input.brief.trim(),...(input.productId?{productId:input.productId}:{}),...(input.kind==="presenter"?{presenter:selected.presenterId === "morgan" ? "morgan" : selected.presenterId ? "alex" : input.presenter || "alex",...selected,...(input.multiShot?{multiShot:true,productImage:product?.imageUrl || input.productImage,productName:product?.name || input.productName!.trim(),delivery:input.delivery||"natural"}:{providerBudgetUsd:1.1})}:{}),brandId:brand.id,campaignId:campaign.id,generationJobId,weekStart:today,weekEnd:today,weekNumber:1,cycle:1,requestId:input.requestId,mix:{images:input.kind==="ad"?1:0,motionReels:input.kind==="reel"?1:0,aiVideos:0},slots:[slot],oneTime:false,preparationCredits:prep,completionCredits:Math.max(0,credits-prep),packCredits:credits};
    const connections=await tx.socialConnection.findMany({where:{organizationId:ctx.organizationId,status:"connected"},select:{provider:true}}),platforms=[...new Set(connections.map(c=>c.provider))];
    const parent=await tx.job.create({data:{id,organizationId:ctx.organizationId,type:"EXTRA_CREATION",status:"queued",payload:manifest as any}});
    if(input.kind==="presenter"){
      const item=await tx.contentItem.create({data:{campaignId:campaign.id,type:"presenter_post",platform:platforms.join(","),headline:input.brief.trim().split(/\s+/).slice(0,7).join(" "),caption:input.brief.trim(),status:"draft"}});
      await tx.job.update({where:{id:parent.id},data:{result:{items:[{slotKey:slot.key,contentItemId:item.id}]}}});
    }else{
      const brief=`Create exactly ONE ${input.kind==="ad"?"branded image ad":"15-second photo-motion reel draft"} for ${brand.name}. Follow the assigned planKey and topic. Customer direction: ${input.brief.trim()}. Keep the headline at most 8 words and the caption concise. Use verified business facts only; never invent prices, offers or testimonials. ${product?`Use only the actual saved photos of ${product.name}; preserve its appearance.`:"Use illustrative scenes about the business, without naming an exact physical product model or inventing its appearance."}`;
      await tx.job.create({data:{id:generationJobId,organizationId:ctx.organizationId,type:"CREATE_EVERYTHING",payload:{campaignId:campaign.id,extraCreationId:id,weeklySlots:[slot],weeklySources:photos,brief,goal:"awareness",days:1,contentPlan:[{planKey:slot.key,day:1,date:today,type:input.kind==="ad"?"post":"reel_post",platforms,extra:false,occasion:null,topics:product?[product.name]:[]}],dailyPlan:[{day:1,date:today,platforms}],photoSource:product?"website":"ai",imageUrls:photos.map(p=>p.imageUrl),websitePhotoEvidence:photos.map(p=>({imageUrl:p.imageUrl,sourceUrl:p.sourceUrl,title:p.productName})),brandContext:{name:brand.name,voice:brand.voice,positioning:brand.positioning,industry:brand.industry,description:brand.description,targetAudience:brand.targetAudience,website:brand.websiteUrl,approvalRequired:true}} as any}});
    }
    const charged=await tx.subscription.updateMany({where:{organizationId:ctx.organizationId,credits:{gte:credits},status:{in:["active","trialing"]}},data:{credits:{decrement:prep}}});
    if(charged.count!==1)throw new WeeklyError("Not enough available credits. Nothing was created.",402);
    const after=await tx.subscription.findUniqueOrThrow({where:{organizationId:ctx.organizationId}});
    await tx.creditLedger.create({data:{organizationId:ctx.organizationId,delta:-prep,balanceAfter:after.credits,reason:`extra_${input.kind}`,referenceId:id}});
    return{id,reused:false};
  },{timeout:15000});
}
