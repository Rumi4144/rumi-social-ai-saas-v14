import { rejectTrialBusinessAfterRollback } from "@/lib/billing/trial-business";
import { TrialBusinessError } from "@/lib/billing/trial-policy-errors";
import { NextResponse } from "next/server";
import { socialAccountForSave, WorkspacePlanLimitError } from "@/lib/billing/workspace-limits";
import { tenantContext } from "@/lib/auth/context";
import { prisma } from "@/lib/prisma";
import { googleSelection, requireGoogleWriter, sameAppRequest } from "@/lib/google-business/session";
import { GOOGLE_BUSINESS_PROVIDER, listBusinessLocations } from "@/lib/google-business/client";
export async function POST(req: Request) {
  let trialOrganizationId: string | undefined;
  try {
    const ctx = await tenantContext(); requireGoogleWriter(ctx.role);
    if (!sameAppRequest(req)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    const form = await req.formData();
    const selectionId = String(form.get("selectionId") || "");
    const selectedName = String(form.get("location") || "");
    const { job, payload, grant } = await googleSelection(selectionId, ctx);
    // Recheck the authorized account rather than trusting an ID submitted by the browser.
    const location = (await listBusinessLocations(grant.accessToken)).find(l => l.name === selectedName);
    if (!location) return NextResponse.json({ error: "Choose a business location managed by this Google account." }, { status: 400 });
    trialOrganizationId = ctx.organizationId;
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ctx.organizationId}))`;
      const claim = await tx.job.updateMany({ where: { id: job.id, organizationId: ctx.organizationId, status: "pending" }, data: { status: "completed", payload: {}, result: { location: location.name } } });
      if (!claim.count) throw new Error("Connection session already used.");
      const existing = await socialAccountForSave(tx, ctx.organizationId, GOOGLE_BUSINESS_PROVIDER, location.name, ctx.isSuperAdmin);
      const data = { accountName: location.title, externalId: location.name, status: "connected", encryptedToken: payload.encryptedGrant };
      if (existing) await tx.socialConnection.update({ where: { id: existing.id }, data });
      else await tx.socialConnection.create({ data: { ...data, organizationId: ctx.organizationId, provider: GOOGLE_BUSINESS_PROVIDER, externalId: location.name } });
    });
    return NextResponse.redirect(new URL("/settings?googleBusiness=connected", req.url), 303);
  } catch (error) {
    if(error instanceof TrialBusinessError && trialOrganizationId)await rejectTrialBusinessAfterRollback(trialOrganizationId).catch(()=>console.error("TRIAL_BUSINESS_REJECTION_PENDING")); return NextResponse.redirect(new URL(`/settings/google-business?reason=${error instanceof TrialBusinessError ? "trial_used" : error instanceof WorkspacePlanLimitError ? "plan_limit" : "selection"}`, req.url), 303); }
}
