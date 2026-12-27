import { NextResponse } from "next/server";
import { retryRejectedTrials } from "@/lib/billing/trial-stripe";
export const dynamic="force-dynamic";
export const maxDuration=300;
export async function GET(req:Request){
  if(!process.env.CRON_SECRET)return NextResponse.json({error:"CRON_SECRET_MISSING"},{status:500});
  if(req.headers.get("authorization")!==`Bearer ${process.env.CRON_SECRET}`)return NextResponse.json({error:"Unauthorized"},{status:401});
  try{return NextResponse.json({ok:true,...await retryRejectedTrials()},{headers:{"Cache-Control":"no-store"}});}catch{return NextResponse.json({error:"Trial billing retry is unavailable."},{status:503});}
}
