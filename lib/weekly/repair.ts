import { prisma } from "@/lib/prisma";
import { svgToPublishJpeg } from "@/lib/render/raster";
import { reelAssetId } from "@/lib/reels/storage";
import { weeklyReelAction } from "./reel-completion";
import type { WeeklyManifest } from "./types";

import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Each illustration is tied to its editorial subject. Unmatched posts stay
// in review instead of receiving a duplicate or unrelated stock image.
const subjects = [
  ["Keep One Note After Practice","Keep One Note","After Practice","#35201b"],
  ["Look Closely Before You Play","Look Closely","Before You Play","#142e32"],
  ["Your Before-Playing Checklist","Your Before-Playing","Checklist","#eee6d7"],
  ["Listen Beyond The First Phrase","Listen Beyond","The First Phrase","#101c34"],
  ["Find What Invites You Back","Find What","Invites You Back","#492218"]
];
export async function studyCard(headline: string) {
  const index = subjects.findIndex(([title])=>title===headline.trim());
  if (index<0) return null;
  const [,first,second,bg]=subjects[index];
  const photo = await readFile(join(process.cwd(),"public","weekly-scenes",index+".jpg"));
  const light=index===2;
  const color=light?"#163737":"#fff6e4";
  const accent=light?"#885529":"#f5ce91";
  const top=index===1 || index===3;
  const y=top?0:955;
  const center=index===2 || index===4;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1080" height="1350">
    <rect width="1080" height="1350" fill="${bg}"/>
    <image x="0" y="${top?395:0}" width="1080" height="955" preserveAspectRatio="xMidYMid slice" xlink:href="data:image/jpeg;base64,${photo.toString("base64")}"/>
    <g transform="translate(${center?540:68} ${y})" text-anchor="${center?"middle":"start"}">
    <text y="82" fill="${accent}" font-family="Arial" font-size="30" letter-spacing="7">RUMI GUITARS</text>
    <g fill="${color}" font-family="Cormorant Garamond" font-weight="600" font-size="${light?98:110}">
    <text y="207">${first}</text><text y="317">${second}</text></g></g></svg>`;
}

export async function repairWeeklyDrafts() {
  const since = new Date(Date.now()-7*86400000);
  const jobs = await prisma.job.findMany({where:{ type:"GENERATE_IMAGE", createdAt:{gte:since},
    OR:[{status:"failed",error:{startsWith:"Image provider rejected this request."}},
        {status:"succeeded",result:{path:["fallback"],equals:"study-card"}}],
    payload:{path:["weeklyPackId"],string_starts_with:""} }, orderBy:{createdAt:"desc"},take:40 });
  for (const job of jobs) {
    const p = job.payload as {weeklyPackId:string;weeklySlotKey?:string;contentItemId?:string;campaignId?:string;scenePhotoPlan?:unknown};
    if (!p.contentItemId || !p.campaignId || !p.weeklySlotKey || p.scenePhotoPlan) continue;
    const organizationId = job.organizationId;
    const pack = await prisma.job.findFirst({where:{id:p.weeklyPackId,organizationId,type:"WEEKLY_PACK"}});
    const manifest = pack?.payload as unknown as WeeklyManifest | undefined;
    const slot = manifest?.slots?.find(s=>s.key===p.weeklySlotKey);
    if (manifest?.campaignId!==p.campaignId || slot?.kind!=="image" || slot.productName) continue;
    const previous = (job.result as {assetId?:string}|null)?.assetId;
    if (job.status==="succeeded" && !previous) continue;
    const mediaUrl = job.status==="succeeded" ? "/api/media/"+previous : null;
    const item = await prisma.contentItem.findFirst({where:{id:p.contentItemId,campaignId:p.campaignId,
      campaign:{brand:{organizationId,name:"Rumi Guitars"}},status:"draft",mediaUrl}});
    if (!item?.headline || item.type!=="post") continue;
    const svg = await studyCard(item.headline);
    if (!svg) continue;
    const url = "data:image/jpeg;base64,"+(await svgToPublishJpeg(svg)).toString("base64");
    await prisma.$transaction(async tx=>{
      const lock = await tx.job.updateMany({where:{id:job.id,status:job.status,organizationId,error:job.error,updatedAt:job.updatedAt},data:{status:"succeeded",progress:100,error:null}});
      if (!lock.count) return;
      const busy = await tx.publishJob.count({where:{organizationId,contentItemId:item.id}});
      const pending = await tx.job.count({where:{organizationId,type:"CONTENT_CHANGE_REQUEST",status:"pending",payload:{path:["contentItemId"],equals:item.id}}});
      if (busy || pending) throw new Error("Draft under review");
      const asset = await tx.mediaAsset.create({data:{organizationId,campaignId:item.campaignId,contentItemId:item.id,
        kind:"social_creative",provider:"internal-raster",status:"ready",url,metadata:{width:1080,height:1350,format:"portrait",brandId:manifest.brandId,designStyle:"editorial-scene",illustrativeAI:true}}});
      const saved = await tx.contentItem.updateMany({where:{id:item.id,status:"draft",mediaUrl,headline:item.headline,caption:item.caption,campaignId:item.campaignId},data:{mediaUrl:"/api/media/"+asset.id}});
      if (!saved.count) throw new Error("Draft changed");
      await tx.job.update({where:{id:job.id},data:{result:{assetId:asset.id,contentItemId:item.id,fallback:"editorial-scene",previousAssetId:previous||null,providerError:job.error||(job.result as {providerError?:string}|null)?.providerError||null}}});
    },{isolationLevel:"Serializable"}).catch(()=>console.warn("Deferred weekly draft",job.id));
  }
}

// If the browser closed after upload, use the existing reservation. Never
// create a new reservation, buy scenes or approve the finished MP4.
export async function finishUploadedReels() {
  const rows = await prisma.job.findMany({where:{type:"WEEKLY_REEL_COMPLETION",status:"reserved",
    updatedAt:{lt:new Date(Date.now()-60000),gt:new Date(Date.now()-7*86400000)}},orderBy:{updatedAt:"desc"},take:40});
  for (const row of rows) {
    const p = row.payload as {pathname?:string;contentItemId?:string};
    if (!p.pathname || !p.contentItemId) continue;
    const assetId = reelAssetId(p.pathname);
    const asset = await prisma.mediaAsset.findFirst({where:{id:assetId,organizationId:row.organizationId,contentItemId:p.contentItemId,
      kind:"campaign_video",status:"ready"},select:{id:true}});
    if (!asset || !await prisma.contentItem.findFirst({where:{id:p.contentItemId,status:"draft",campaign:{brand:{organizationId:row.organizationId}}}})) continue;
    await prisma.$transaction(tx=>weeklyReelAction(tx,row.organizationId,{action:"complete",reservationId:row.id,assetId}),
      {isolationLevel:"Serializable"}).catch(()=>console.warn("Deferred uploaded reel",row.id));
  }
}
