import { NextResponse } from "next/server";
import { tenantContext } from "@/lib/auth/context";
import { prisma } from "@/lib/prisma";
import { apiError } from "@/lib/http/errors";
import { readManagedTrialAccess } from "@/lib/billing/trial";
import { readTrialSchedulingUsage } from "@/lib/billing/trial-scheduling";
import { trialVideoSources } from "@/lib/billing/trial-video-sources";
import { runwayConfigured } from "@/lib/video/runway";
export async function GET(){try{const ctx=await tenantContext();const [trial,sub,scheduling,videoSources]=await Promise.all([readManagedTrialAccess(ctx.organizationId),prisma.subscription.findUnique({where:{organizationId:ctx.organizationId},select:{credits:true}}),readTrialSchedulingUsage(ctx.organizationId),trialVideoSources(ctx.organizationId)]);const{record:_record,...state}=trial;return NextResponse.json({...state,checkoutReady:process.env.FIVE_DAY_TRIAL_ENABLED==="true",organizationId:ctx.organizationId,credits:sub?.credits||0,scheduling,videoSources,videoConfigured:runwayConfigured()},{headers:{"Cache-Control":"private, no-store"}});}catch(error){return apiError(error,"Could not load your trial guide.");}}
