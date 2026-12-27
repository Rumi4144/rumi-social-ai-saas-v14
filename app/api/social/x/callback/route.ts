import { rejectTrialBusinessAfterRollback } from "@/lib/billing/trial-business";
import { TrialBusinessError } from "@/lib/billing/trial-policy-errors";
import { cookies } from "next/headers";
import { socialAccountForSave, WorkspacePlanLimitError } from "@/lib/billing/workspace-limits";
import { NextResponse } from "next/server";
import { tenantContext } from "@/lib/auth/context";
import { prisma } from "@/lib/prisma";
import { encryptSecret } from "@/lib/security/crypto";
import { X_COOKIE, X_COOKIE_PATH, X_OAUTH_TYPE, XConnectionError, consumeXSession, exchangeXCode, requireXWriter, revokeXGrant, xAccount, xConfigVersion, xCredentials, xId, xOrigin, type XGrant, type XCredentials } from "@/lib/x/connection";

export const maxDuration = 60;
export async function GET(req: Request) {
  const finish = (query: string) => {
    const response = NextResponse.redirect(new URL(`/settings/x?${query}`, xOrigin()));
    response.cookies.set(X_COOKIE, "", { path: X_COOKIE_PATH, maxAge: 0 });
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  };
  let trialOrganizationId: string | undefined;
  let grant: XGrant | undefined, credentials: XCredentials | null = null, sessionId: string | undefined;
  try {
    const url = new URL(req.url);
    if (url.origin !== xOrigin()) return finish("reason=session");
    const ctx = await tenantContext(); requireXWriter(ctx.role);
    const session = await consumeXSession(url.searchParams.get("state") || "", (await cookies()).get(X_COOKIE)?.value, ctx);
    sessionId = session.id;
    if (url.searchParams.has("error")) return finish("reason=cancelled");
    const code = url.searchParams.get("code");
    if (!code || code.length > 4096) return finish("reason=session");
    credentials = await xCredentials(ctx.organizationId);
    if (!credentials || xConfigVersion(credentials) !== session.configVersion) return finish("reason=setup");
    grant = await exchangeXCode(code, session.verifier, credentials);
    const account = await xAccount(grant.accessToken);
    const id = xId("account", `${ctx.organizationId}:${account.id}`);
    const data = { accountName: account.username, externalId: account.id, status: "connected", encryptedToken: encryptSecret(JSON.stringify(grant)) };
    trialOrganizationId = ctx.organizationId;
    await prisma.$transaction(async tx => {
      const existing = await socialAccountForSave(tx, ctx.organizationId, "x", account.id, ctx.isSuperAdmin);
      const claim = await tx.job.deleteMany({ where: { id: session.id, organizationId: ctx.organizationId, type: X_OAUTH_TYPE, status: "exchanging" } });
      if (!claim.count) throw new Error("X_SESSION");
      if (existing) await tx.socialConnection.update({ where: { id: existing.id }, data });
      else await tx.socialConnection.create({ data: { id, organizationId: ctx.organizationId, provider: "x", ...data } });
    // The workspace lock serializes slot claims. ReadCommitted ensures a
    // waiter sees accounts committed by other providers after it acquires it.
    }, { isolationLevel: "ReadCommitted" });
    return finish("status=connected");
  } catch (error) {
    if(error instanceof TrialBusinessError && trialOrganizationId)await rejectTrialBusinessAfterRollback(trialOrganizationId).catch(()=>console.error("TRIAL_BUSINESS_REJECTION_PENDING"));
    if (grant && credentials) await revokeXGrant(grant, credentials);
    const reason = error instanceof TrialBusinessError ? "trial_used" : error instanceof WorkspacePlanLimitError ? "plan_limit" : error instanceof XConnectionError ? error.reason : error instanceof Error && error.message === "X_SESSION" ? "session" : "connection";
    return finish(`reason=${reason}`);
  } finally {
    if (sessionId) await prisma.job.deleteMany({ where: { id: sessionId, type: X_OAUTH_TYPE } }).catch(() => {});
  }
}
