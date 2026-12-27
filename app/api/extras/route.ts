import { PresenterAccessError } from "@/lib/presenter/catalog";
import { NextResponse } from "next/server";
import { z } from "zod";
import { tenantContext } from "@/lib/auth/context";
import { extrasView, prepareExtra, extraSummary } from "@/lib/extras/service";
import { advancePresenter } from "@/lib/extras/presenter";
import { PRESENTER_SCRIPT_LIMIT, PRESENTER_WORD_LIMIT, MULTISHOT_PRESENTER_CREDITS, extraOptions } from "@/lib/extras/catalog";
import { WeeklyError } from "@/lib/weekly/service";
import { apiError } from "@/lib/http/errors";
export const maxDuration=180;
const headers={"Cache-Control":"private, no-store"};
const create=z.object({action:z.literal("create"),requestId:z.string().uuid(),brandId:z.string().min(1).max(100),kind:z.enum(["ad","reel","presenter"]),brief:z.string().trim().min(3).max(1000),productId:z.string().min(1).max(100).optional(),productImage:z.string().max(1_400_000).optional(),productName:z.string().trim().min(1).max(180).optional(),multiShot:z.boolean().optional().default(false),presenterId:z.string().regex(/^[a-z]+$/).max(40).optional(),characterImage:z.string().max(1_400_000).optional(),delivery:z.enum(["natural","spanish","relaxed","british","australian","french","persian","cowboy","newyork"]).optional(),presenter:z.enum(["alex","morgan"]).optional(),expectedCredits:z.number().int().positive()}).strict().superRefine((v,ctx)=>{
  if(v.kind==="presenter" && (v.brief.length>PRESENTER_SCRIPT_LIMIT || v.brief.split(/\s+/).length>PRESENTER_WORD_LIMIT))ctx.addIssue({code:z.ZodIssueCode.custom,message:`Use a presenter script up to ${PRESENTER_SCRIPT_LIMIT} characters and ${PRESENTER_WORD_LIMIT} words.`});
  if(v.kind!=="presenter" && (v.presenterId || v.multiShot || v.productImage || v.productName || v.characterImage || v.delivery))ctx.addIssue({code:z.ZodIssueCode.custom,message:"Product references are only used for presenter videos."});
  if(v.kind==="presenter" && v.multiShot && ((!v.productId && (!v.productImage || !v.productName)) || (v.productId && v.productImage)))ctx.addIssue({code:z.ZodIssueCode.custom,message:"Choose a saved product, or upload its photo and enter its name."});
  if(v.kind==="presenter" && !v.multiShot && (v.productId || v.productImage || v.productName || v.delivery))ctx.addIssue({code:z.ZodIssueCode.custom,message:"Product references require multi-shot mode."});
  if(v.kind==="presenter" && v.expectedCredits !== (v.multiShot ? MULTISHOT_PRESENTER_CREDITS : extraOptions.presenter.credits))ctx.addIssue({code:z.ZodIssueCode.custom,message:"Review the current presenter credit cost."});
});
const advance=z.object({action:z.literal("advance"),id:z.string().regex(/^extra-[a-f0-9]{40}$/)}).strict();
function failure(error:unknown){return error instanceof WeeklyError || error instanceof PresenterAccessError?NextResponse.json({error:error.message},{status:error.status,headers}):apiError(error,"Could not complete that request. Your saved creations are preserved.");}
export async function GET(req:Request){try{const ctx=await tenantContext();const id=new URL(req.url).searchParams.get("id");return NextResponse.json(id?await extraSummary(ctx,id):await extrasView(ctx),{headers});}catch(error){return failure(error);}}
export async function POST(req:Request){try{
  if(Number(req.headers.get("content-length"))>3_100_000)throw new WeeklyError("Choose smaller reference photos. Each prepared image must be under 1.2 MB.",413);
  const ctx=await tenantContext();
  if(ctx.role==="viewer")throw new WeeklyError("Your access is read-only.",403);
  if(req.headers.get("origin")!==new URL(req.url).origin)throw new WeeklyError("Request origin is not allowed.",403);
  const body=await req.json().catch(()=>null),next=advance.safeParse(body);
  if(next.success){await advancePresenter(ctx.organizationId,next.data.id);return NextResponse.json(await extraSummary(ctx,next.data.id),{headers});}
  const parsed=create.safeParse(body);
  if(!parsed.success)return NextResponse.json({error:parsed.error.issues[0]?.message || "Review your creation and credit cost."},{status:400,headers});
  return NextResponse.json(await prepareExtra(ctx,parsed.data),{headers});
}catch(error){return failure(error);}}
