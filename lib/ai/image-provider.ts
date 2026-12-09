import {createHash} from 'node:crypto';
import {prisma} from '@/lib/prisma';
import {fetchPublicBytes} from '@/lib/reels/public-fetch';
import {FLARE_MODEL, REGULAR_IMAGE_QUALITY, regularImageSize} from './image-models';
import {composeAd, type AdTypography} from './ad-compositor';

const PNG_SIGNATURE = Buffer.from([137,80,78,71,13,10,26,10]);
const STYLE_DIRECTION = "Vertical 4:5 premium commercial artwork, dark luxury studio atmosphere, warm amber and golden spotlights, deep but detailed shadow contrast, soft bokeh depth, luminous golden concentric soundwave or energy ripples radiating outward from the central subject, quiet clean negative space in the upper third. Photorealistic materials and believable lighting. Absolutely no text, letters, numbers, logos, watermarks, labels, signs, signatures, or interface elements.";
type Settings = { provider:string; model:string; quality?:string; size?:string; styled?:boolean };
type SavedResult = { taskId?:string; pollingUrl?:string; url?:string; base64?:string; composited?:boolean };
type Input = {
 organizationId:string; requestId:string; prompt:string; requestDescription?:string; format:string;
 adCopy?:AdTypography; productImageUrls?:string[];
};

export function imageConfiguration(input?:Pick<Input,'adCopy'|'productImageUrls'|'format'>) {
 const refs=(input?.productImageUrls||[]).filter(Boolean);
 if(input?.adCopy){
  if(refs.length){
   if(!process.env.WAVESPEED_API_KEY)throw new Error('WAVESPEED_API_KEY_MISSING_FOR_PRODUCT_REFERENCE');
   return {provider:'wavespeed',model:'wavespeed-ai/flux-2-klein-4b/edit',size:'1024x1280',styled:true};
  }
  if(process.env.BFL_API_KEY)return {provider:'bfl',model:'flux-3-image-klein',size:'1024x1280',styled:true};
 }
 if(!process.env.OPENAI_API_KEY)throw new Error('OPENAI_API_KEY_MISSING');
 return {provider:'openai',model:FLARE_MODEL,quality:REGULAR_IMAGE_QUALITY,size:regularImageSize(input?.format||'portrait'),styled:false};
}
export function imagePollingUrl(value:string){
 const url=new URL(value);
 if(url.protocol!=='https:'||url.username||url.password||url.port||!/^api(?:\.[a-z0-9-]+)?\.bfl\.(?:ai|ml)$/.test(url.hostname)||url.pathname!=='/v1/get_result')throw new Error('Invalid image status address.');
 return url.toString();
}
function wavespeedResultUrl(taskId:string){
 if(!/^[A-Za-z0-9_-]{1,150}$/.test(taskId))throw new Error('Invalid image task identifier.');
 return `https://api.wavespeed.ai/api/v3/predictions/${encodeURIComponent(taskId)}/result`;
}
function isPng(bytes:Buffer){return bytes.length>=24&&bytes.length<=20_000_000&&bytes.subarray(0,8).equals(PNG_SIGNATURE);}
export class ImageRejectedError extends Error {readonly status=422;constructor(){super("Image provider rejected this request.");}}
export class ImagePendingError extends Error {constructor(){super('Image request saved. Retry this same request to check it; a second image will not be purchased.');}}
function completed(bytes:Buffer<ArrayBufferLike>,settings:Settings,adCopy?:AdTypography|null){
 if(!isPng(bytes))throw new ImagePendingError();
 const size=`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
 if(settings.size && size!==settings.size)throw new ImagePendingError();
 return {base64:bytes.toString('base64'),provider:settings.provider,model:settings.model,size,quality:settings.quality,...(adCopy?{adCopy}:{})};
}
async function submit(input:Input,settings:Settings):Promise<SavedResult>{
 const prompt=settings.styled? `${STYLE_DIRECTION}\n\nBusiness-specific scene: ${input.prompt}`:input.prompt;
 if(settings.provider==='bfl'){
  const response=await fetch('https://api.bfl.ai/v1/flux-3-image-klein',{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(120000),headers:{'Content-Type':'application/json','x-key':process.env.BFL_API_KEY!},body:JSON.stringify({prompt,aspect_ratio:'4:5',resolution:'1k',output_format:'png'})});
  if(!response.ok){if([400,401,402,403,404,422,429].includes(response.status))throw new ImageRejectedError();throw new ImagePendingError();}
  const body=await response.json();if(typeof body.id!=='string'||typeof body.polling_url!=='string')throw new ImagePendingError();
  return {taskId:body.id,pollingUrl:imagePollingUrl(body.polling_url)};
 }
 if(settings.provider==='wavespeed'){
  const response=await fetch('https://api.wavespeed.ai/api/v3/wavespeed-ai/flux-2-klein-4b/edit',{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(120000),headers:{'Content-Type':'application/json',Authorization:`Bearer ${process.env.WAVESPEED_API_KEY!}`},body:JSON.stringify({images:input.productImageUrls,prompt,aspect_ratio:'4:5',output_format:'png'})});
  if(!response.ok){if([400,401,402,403,404,422,429].includes(response.status))throw new ImageRejectedError();throw new ImagePendingError();}
  const body=await response.json();const taskId=body.data?.id;
  if(typeof taskId!=='string'||!/^[A-Za-z0-9_-]{1,150}$/.test(taskId))throw new ImagePendingError();
  return {taskId};
 }
 const response=await fetch('https://api.openai.com/v1/images/generations',{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(120000),headers:{'Content-Type':'application/json',Authorization:`Bearer ${process.env.OPENAI_API_KEY!}`},body:JSON.stringify({model:settings.model,prompt,size:settings.size,quality:settings.quality,output_format:'png',n:1})});
 if(!response.ok){if([400,401,402,403,404,422,429].includes(response.status))throw new ImageRejectedError();throw new ImagePendingError();}
 const body=await response.json(),encoded=body.data?.[0]?.b64_json;
 if(body.data?.length!==1||typeof encoded!=='string'||encoded.length>27_000_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw new ImagePendingError();
 const bytes=Buffer.from(encoded,'base64');if(!isPng(bytes))throw new ImagePendingError();
 return {base64:encoded};
}
async function saveTask(id:string,data:Record<string,unknown>){
 try{await prisma.job.update({where:{id},data});}
 catch{try{await prisma.job.update({where:{id},data});}catch{throw new ImagePendingError();}}
}
async function poll(settings:Settings,result:SavedResult):Promise<SavedResult>{
 if(!result.taskId&&!result.pollingUrl)return result;
 const deadline=Date.now()+90000;
 while(!result.url&&Date.now()<deadline){
  let response:Response,state:any;
  if(settings.provider==='bfl'){
   if(!result.pollingUrl||!process.env.BFL_API_KEY)throw new ImagePendingError();
   response=await fetch(imagePollingUrl(result.pollingUrl),{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000),headers:{'x-key':process.env.BFL_API_KEY}});
   if(!response.ok)throw new ImagePendingError();state=await response.json();
   if(['Error','Failed','Content Moderated','Request Moderated','Task not found'].includes(state.status))throw new ImageRejectedError();
   if(state.status==='Ready'){if(typeof state.result?.sample!=='string')throw new ImagePendingError();result={...result,url:state.result.sample};break;}
  }else if(settings.provider==='wavespeed'){
   if(!result.taskId||!process.env.WAVESPEED_API_KEY)throw new ImagePendingError();
   response=await fetch(wavespeedResultUrl(result.taskId),{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000),headers:{Authorization:`Bearer ${process.env.WAVESPEED_API_KEY}`}});
   if(!response.ok)throw new ImagePendingError();state=await response.json();
   if(state.data?.status==='failed'||state.data?.status==='cancelled'||state.data?.status==='timeout'||state.data?.status==='deleted')throw new ImageRejectedError();
   if(state.data?.status==='completed'){const url=state.data.outputs?.[0];if(typeof url!=='string')throw new ImagePendingError();result={...result,url};break;}
  }else throw new ImagePendingError();
  await new Promise(resolve=>setTimeout(resolve,1500));
 }
 return result;
}

// Durable idempotency claim is written before any paid provider call.
export async function generateImage(input:Input){
 const productImageUrls=(input.productImageUrls||[]).slice(0,8);
 const id='image-provider-'+createHash('sha256').update(JSON.stringify([input.organizationId,input.requestId])).digest('hex').slice(0,40);
 const fingerprintData=input.adCopy||productImageUrls.length?[input.requestDescription??input.prompt,input.format,input.adCopy||null,productImageUrls]:[input.requestDescription??input.prompt,input.format];
 const fingerprint=createHash('sha256').update(JSON.stringify(fingerprintData)).digest('hex');
 let job=await prisma.job.findFirst({where:{id,organizationId:input.organizationId,type:'IMAGE_PROVIDER_TASK'}});
 let claimed=false;
 if(!job){
  const config=imageConfiguration({...input,productImageUrls});
  try{job=await prisma.job.create({data:{id,organizationId:input.organizationId,type:'IMAGE_PROVIDER_TASK',status:'submitting',payload:{fingerprint,prompt:input.prompt,...config,adCopy:input.adCopy||null,productImageUrls}}});claimed=true;}
  catch{job=await prisma.job.findFirst({where:{id,organizationId:input.organizationId,type:'IMAGE_PROVIDER_TASK'}});if(!job)throw new ImagePendingError();}
 }
 const payload=job.payload as Settings & {fingerprint:string;prompt:string;adCopy?:AdTypography|null;productImageUrls?:string[]};
 if(payload.fingerprint!==fingerprint)throw new Error('This image request belongs to a different description.');
 let result=(job.result||{}) as SavedResult;
 if(job.status==='failed')throw new ImageRejectedError();
 if(result.base64){
  let bytes: Buffer<ArrayBufferLike>=Buffer.from(result.base64,'base64');
  if(payload.adCopy&&!result.composited){
   bytes=(await composeAd(bytes,payload.adCopy ?? undefined)).buffer;
   const output=completed(bytes,payload,payload.adCopy);
   result={...result,base64:output.base64,composited:true};
   try{await prisma.job.update({where:{id},data:{status:'succeeded',result}});}
   catch{await prisma.job.update({where:{id},data:{status:'succeeded',result}});}
   return output;
  }
  return completed(bytes,payload,payload.adCopy);
 }
 if(claimed){
  try{
   result=await submit(input,payload);
   await saveTask(id,{status:'running',result});
  }catch(error){
   if(error instanceof ImageRejectedError){await prisma.job.update({where:{id},data:{status:'failed',error:'Image provider rejected this request.'}});throw error;}
   throw new ImagePendingError();
  }
 }
 if(!result.base64&&!result.url){
  try{
   result=await poll(payload,result);
   if(result.url)await prisma.job.update({where:{id},data:{status:'running',result}});
  }catch(error){
   if(error instanceof ImageRejectedError){await prisma.job.update({where:{id},data:{status:'failed',error:'Image provider rejected this request.'}});throw error;}
   throw error;
  }
 }
 if(result.url&&!result.base64){
  const image=await fetchPublicBytes(result.url,20_000_000);
  if(!image.contentType.toLowerCase().startsWith('image/png')||!isPng(image.bytes))throw new ImagePendingError();
  result={...result,base64:image.bytes.toString('base64')};
  await prisma.job.update({where:{id},data:{status:'running',result}});
 }
 if(!result.base64)throw new ImagePendingError();
 let bytes: Buffer<ArrayBufferLike>=Buffer.from(result.base64,'base64');
 if(!isPng(bytes))throw new ImagePendingError();
 if(payload.adCopy)bytes=(await composeAd(bytes,payload.adCopy ?? undefined)).buffer;
 const finished=completed(bytes,payload,payload.adCopy);
 result={...result,base64:finished.base64,composited:Boolean(payload.adCopy)};
 try{await prisma.job.update({where:{id},data:{status:'succeeded',result}});}
 catch{await prisma.job.update({where:{id},data:{status:'succeeded',result}});}
 return finished;
}
