import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { photoAllowsAutomaticUse } from "@/lib/ai/photo-eligibility";
import { fetchPublicBytes } from "@/lib/reels/public-fetch";
export function trialImageEligible(asset:{url:string|null;metadata:unknown}){return !!asset.url&&photoAllowsAutomaticUse(asset.metadata)&&(/^data:image\/(png|jpeg|webp);base64,/.test(asset.url)||/^https:\/\//.test(asset.url));}
export async function trialVideoSources(organizationId:string){
 const images=await prisma.mediaAsset.findMany({where:{organizationId,status:"ready",kind:{in:["ai_image","social_creative"]}},orderBy:{createdAt:"desc"},take:30});
 const campaigns=await prisma.campaign.findMany({where:{id:{in:images.flatMap(a=>a.campaignId?[a.campaignId]:[])},brand:{organizationId}},select:{id:true,brandId:true}});
 return images.filter(a=>trialImageEligible(a)&&(!a.campaignId||campaigns.some(c=>c.id===a.campaignId))).map(a=>({id:a.id,brandId:campaigns.find(c=>c.id===a.campaignId)?.brandId||null,label:(a.metadata as {label?:string}|null)?.label||a.prompt?.slice(0,120)||"Saved image",imageUrl:`/api/reels/media?assetId=${encodeURIComponent(a.id)}&thumbnail=1`}));
}
export async function trialSourceImage(url:string){
 let bytes:Buffer;
 if(url.startsWith("data:")){const match=/^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(url);if(!match||url.length>28_000_000)throw new Error("Source image is unavailable.");bytes=Buffer.from(match[1],"base64");}
 else bytes=(await fetchPublicBytes(url,20_000_000)).bytes;
 const image=await sharp(bytes,{limitInputPixels:30_000_000}).rotate().resize(1280,1280,{fit:"inside",withoutEnlargement:true}).jpeg({quality:85}).toBuffer();
 if(image.length>2_000_000)throw new Error("Choose a smaller source image.");return`data:image/jpeg;base64,${image.toString("base64")}`;
}
