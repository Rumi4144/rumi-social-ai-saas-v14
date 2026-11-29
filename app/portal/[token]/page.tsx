import {prisma} from "@/lib/prisma";
import {hashShareToken} from "@/lib/agency/share";
import {appCreativeMedia, signCreativeMedia} from "@/lib/publishing/creative-media-url";
import {notFound} from "next/navigation";
import CampaignApprovalReview from "@/components/CampaignApprovalReview";
export default async function Portal({params}:{params:Promise<{token:string}>}){
 const {token}=await params;
 const share=await prisma.approvalShare.findUnique({where:{tokenHash:hashShareToken(token)}});
 if(!share||share.expiresAt<new Date())notFound();
 const campaign=await prisma.campaign.findFirst({where:{id:share.campaignId,brand:{organizationId:share.organizationId}},include:{items:{orderBy:{createdAt:'asc'}},brand:true}});
 if(!campaign)notFound();
 const creativeIds = campaign.items.flatMap(({mediaUrl}) => {
   const id = mediaUrl && appCreativeMedia(mediaUrl)?.id;
   return id ? [id] : [];
 });
 const assets = creativeIds.length ? await prisma.mediaAsset.findMany({
   where: { id: { in: creativeIds }, organizationId: share.organizationId, campaignId: campaign.id, kind: "social_creative", status: "ready" },
   select: { id: true, contentItemId: true },
 }) : [];
 const owned = new Map(assets.map(asset => [asset.id, asset.contentItemId]));
 const items = campaign.items.map(({id,headline,caption,platform,type,mediaUrl}) => {
   const creative = mediaUrl && appCreativeMedia(mediaUrl);
   if (creative) {
     if (owned.get(creative.id) !== id) mediaUrl = "unavailable";
     else {
       const preview = signCreativeMedia(creative.url, share.organizationId, share.expiresAt.getTime());
       mediaUrl = preview.pathname + preview.search;
     }
   }
   return {id,headline,caption,platform,type,mediaUrl};
 });
 return <main className="portal"><div className="portalbrand">CAMPAIGN APPROVAL</div><h1>{campaign.title}</h1><p>Prepared for <b>{campaign.brand.name}</b></p><CampaignApprovalReview token={token} items={items} allowComments={share.allowComments} status={share.status}/></main>;
}
