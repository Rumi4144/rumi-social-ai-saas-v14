import { prisma } from "@/lib/prisma";
import { svgToPublishJpeg } from "@/lib/render/raster";
import { reelAssetId } from "@/lib/reels/storage";
import { weeklyReelAction } from "./reel-completion";
import type { WeeklyManifest } from "./types";

// A typeset alternative to a missing photograph. Only existing
// wording from the draft is used. No external assets or provider calls.
export function studyCard(headline: string, day: number) {
  const colors = ["#173c38","#342440","#18354e","#73352b","#25352b","#402537","#162e37"];
  const ink = colors[day-1];
  const lines: string[] = [];
  for (const word of headline.trim().split(/\s+/)) {
    if (word.length > 18) return null;
    if (!lines.length || lines.at(-1)!.length + word.length >= 18) lines.push(word);
    else lines[lines.length-1] += " " + word;
  }
  if (!ink || !headline.trim() || lines.length > 4) return null;
  const escape = (s:string) => s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  const strings = Array.from({length:6},(_,i)=>'<path stroke="#f3ddb1" stroke-width="'+(6-i*0.8)+'" d="M-400 '+(980+i*24)+'h1900"/>').join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350">
    <rect width="1080" height="1350" fill="${ink}"/>
    <g fill="#edc989" font-family="Arial" font-size="32" letter-spacing="6">
    <text x="76" y="105">RUMI GUITARS</text><text x="938" y="105">0${day}</text></g>
    <path stroke="#edc989" stroke-width="2" d="M76 155H1004"/>
    ${lines.map((line,i)=>`<text x="70" y="${312+i*114}" fill="#fff5e3" font-family="Cormorant Garamond" font-weight="600" font-size="${Math.min(106,Math.floor(1440/line.length))}">${escape(line)}</text>`).join("")}
    <g transform="rotate(${(day-5)*5} 540 1040)">
    <circle cx="540" cy="1040" r="319" fill="#d89b58"/>
    <circle cx="540" cy="1040" r="303" stroke="${ink}" stroke-width="18" stroke-dasharray="6 7" fill="none"/>
    <circle cx="540" cy="1040" r="282" stroke="#fff0c4" stroke-width="4" fill="#10151a"/>
    ${strings}</g></svg>`;
}

export async function repairWeeklyDrafts() {
  const since = new Date(Date.now()-7*86400000);
  const jobs = await prisma.job.findMany({where:{ type:"GENERATE_IMAGE", status:"failed",
    createdAt:{gte:since}, error:{startsWith:"Image provider rejected this request."},
    payload:{path:["weeklyPackId"],string_starts_with:""} }, orderBy:{createdAt:"desc"},take:40 });
  for (const job of jobs) {
    const p = job.payload as {weeklyPackId:string;weeklySlotKey?:string;contentItemId?:string;campaignId?:string;scenePhotoPlan?:unknown};
    if (!p.contentItemId || !p.campaignId || !p.weeklySlotKey || p.scenePhotoPlan) continue;
    const organizationId = job.organizationId;
    const pack = await prisma.job.findFirst({where:{id:p.weeklyPackId,organizationId,type:"WEEKLY_PACK"}});
    const manifest = pack?.payload as unknown as WeeklyManifest | undefined;
    const slot = manifest?.slots?.find(s=>s.key===p.weeklySlotKey);
    if (manifest?.campaignId!==p.campaignId || slot?.kind!=="image" || slot.productName) continue;
    const item = await prisma.contentItem.findFirst({where:{id:p.contentItemId,campaignId:p.campaignId,
      campaign:{brand:{organizationId,name:"Rumi Guitars"}},status:"draft",mediaUrl:null}});
    if (!item?.headline || item.type!=="post") continue;
    const svg = studyCard(item.headline,slot.day);
    if (!svg) continue;
    const url = "data:image/jpeg;base64,"+(await svgToPublishJpeg(svg)).toString("base64");
    await prisma.$transaction(async tx=>{
      const lock = await tx.job.updateMany({where:{id:job.id,status:"failed",organizationId,error:job.error},data:{status:"succeeded",progress:100,error:null}});
      if (!lock.count) return;
      const busy = await tx.publishJob.count({where:{organizationId,contentItemId:item.id}});
      const pending = await tx.job.count({where:{organizationId,type:"CONTENT_CHANGE_REQUEST",status:"pending",payload:{path:["contentItemId"],equals:item.id}}});
      if (busy || pending) throw new Error("Draft under review");
      const asset = await tx.mediaAsset.create({data:{organizationId,campaignId:item.campaignId,contentItemId:item.id,
        kind:"social_creative",provider:"internal-raster",status:"ready",url,metadata:{width:1080,height:1350,format:"portrait",brandId:manifest.brandId,designStyle:"study-card"}}});
      const saved = await tx.contentItem.updateMany({where:{id:item.id,status:"draft",mediaUrl:null,headline:item.headline,caption:item.caption,campaignId:item.campaignId},data:{mediaUrl:"/api/media/"+asset.id}});
      if (!saved.count) throw new Error("Draft changed");
      await tx.job.update({where:{id:job.id},data:{result:{assetId:asset.id,contentItemId:item.id,fallback:"study-card",providerError:job.error}}});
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
