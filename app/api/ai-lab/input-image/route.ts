import {tenantContext} from '@/lib/auth/context';
import {prisma} from '@/lib/prisma';
import {labCanRun} from '@/lib/ai-lab/catalog';
import {fetchPublicBytes} from '@/lib/reels/public-fetch';
import {apiError} from '@/lib/http/errors';
import {assertLabPresenterAccess,identifyLabPresenterUpload} from '@/lib/ai-lab/presenters';
export async function GET(req:Request){
 try{
  const ctx=await tenantContext();if(!labCanRun(ctx.role, ctx.isSuperAdmin))throw new Error('FORBIDDEN');
  const id=new URL(req.url).searchParams.get('assetId')||'';
  const asset=await prisma.mediaAsset.findFirst({where:{id,organizationId:ctx.organizationId,kind:'ai_lab_input',status:'ready',createdAt:{gt:new Date(Date.now()-6*86400000)}}});
  if(!asset?.url||(asset.metadata as {kind?:string})?.kind!=='image')return new Response('Photo unavailable. Upload the original again.',{status:404});
  const meta=asset.metadata as {source?:string;presenterId?:string;presenterIds?:string[]};
  for(const id of new Set([meta.presenterId,...(meta.presenterIds||[])]))await assertLabPresenterAccess(ctx.organizationId,id);
  const {bytes,contentType}=await fetchPublicBytes(asset.url,20000000);
  if(!/^image\/(png|jpeg|webp)(?:;|$)/.test(contentType))return new Response('Image unavailable',{status:422});
  if(meta.source!=="generated_holding"){
   if(!meta.presenterId)await identifyLabPresenterUpload(ctx.organizationId,bytes);
  }
  return new Response(new Uint8Array(bytes),{headers:{'Content-Type':contentType,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }catch(error){return apiError(error,'Could not load the product photo. Upload the original again.');}
}
