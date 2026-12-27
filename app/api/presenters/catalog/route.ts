import { NextResponse } from "next/server";
import { tenantContext } from "@/lib/auth/context";
import { prisma } from "@/lib/prisma";
import { apiError } from "@/lib/http/errors";
import { getPresenterCatalog } from "@/lib/presenter/catalog";
export async function GET(){try{const ctx=await tenantContext();const sub=await prisma.subscription.findUnique({where:{organizationId:ctx.organizationId},select:{plan:true,status:true}});return NextResponse.json(getPresenterCatalog({organizationId:ctx.organizationId,...sub}),{headers:{"Cache-Control":"private, no-store","Vary":"Cookie"}});}catch(error){return apiError(error,"Could not load presenters.");}}
