import { tenantContext } from "@/lib/auth/context";
import { prisma } from "@/lib/prisma";
import { apiError } from "@/lib/http/errors";
import { assertPresenterAccess, PresenterAccessError } from "@/lib/presenter/catalog";
import { presenterImage } from "@/lib/presenter/images";
export async function GET(_req:Request,context:{params:Promise<{id:string}>}){try{
  const ctx=await tenantContext(),{id}=await context.params;
  const sub=await prisma.subscription.findUnique({where:{organizationId:ctx.organizationId},select:{plan:true,status:true}});
  assertPresenterAccess({organizationId:ctx.organizationId,...sub},id);
  const image=await presenterImage(id);
  return new Response(new Uint8Array(image),{headers:{"Content-Type":"image/jpeg","Cache-Control":"private, no-store","Vary":"Cookie","X-Content-Type-Options":"nosniff"}});
}catch(error){if(error instanceof PresenterAccessError)return Response.json({error:"Presenter not available in this workspace."},{status:404,headers:{"Cache-Control":"private, no-store"}});return apiError(error,"Could not load presenter image.");}}
