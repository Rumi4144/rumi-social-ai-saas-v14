import { NextResponse } from "next/server";
import Stripe from "stripe";
import { tenantContext } from "@/lib/auth/context";
import { canManageBilling } from "@/lib/billing/access";
import { stripeBillingConfigurationValid } from "@/lib/billing/mode";
import { reconcileManagedTrialCheckout } from "@/lib/billing/trial-stripe";
import { rateLimit } from "@/lib/security/rate-limit";
import { apiError } from "@/lib/http/errors";
export const maxDuration=60;
const reply=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"private, no-store"}});
export async function POST(req:Request){try{
  const ctx=await tenantContext();if(!canManageBilling(ctx.role,ctx.isSuperAdmin))return reply({error:"Only the workspace owner or administrator can confirm trial billing."},403);
  if(req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Request origin is not allowed."},403);
  if(Number(req.headers.get("content-length"))>1024)return reply({error:"Send an empty confirmation request."},400);
  const body=await req.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).length)return reply({error:"Send an empty confirmation request; billing IDs are not accepted."},400);
  if(!(await rateLimit(`trial-reconcile:${ctx.organizationId}:${ctx.userId}`,5,60000,{failClosed:true})).ok)return reply({error:"Please wait a moment before checking card confirmation again."},429);
  if(!stripeBillingConfigurationValid())return reply({error:"Trial billing confirmation is not available yet."},503);
  const result=await reconcileManagedTrialCheckout(new Stripe(process.env.STRIPE_SECRET_KEY!,{timeout:10000,maxNetworkRetries:0}),ctx.organizationId);
  return reply(result,result.pending?202:200);
}catch(error){return apiError(error,"Card confirmation could not be checked. Your saved work is preserved.");}}
