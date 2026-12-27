import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { readManagedTrialAccess } from "@/lib/billing/trial";
import { TrialBusinessError } from "@/lib/billing/trial-policy-errors";
export { TrialBusinessError } from "@/lib/billing/trial-policy-errors";

export const TRIAL_BUSINESS_CLAIM_TYPE = "TRIAL_BUSINESS_CLAIM";
const providers = new Set(["facebook", "instagram", "youtube", "tiktok", "x", "google_business"]);
/** Authentic provider IDs only. Never use display names, emails, website text, or IP addresses. */
export async function assertAndClaimTrialBusinessInTransaction(tx: Prisma.TransactionClient, input: { organizationId: string; provider: string; externalId: string; activate?: boolean }) {
  if (!providers.has(input.provider) || !input.externalId) return;
  const trial = await readManagedTrialAccess(input.organizationId, tx);
  if (!trial.managed || trial.paid) return;
  const hash = createHash("sha256").update(JSON.stringify([input.provider, input.externalId])).digest("hex");
  const id = `trial-business-${hash}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
  const previous = await tx.job.findUnique({ where: { id } });
  if (previous && (previous.type !== TRIAL_BUSINESS_CLAIM_TYPE || previous.organizationId !== input.organizationId)) throw new TrialBusinessError();
  // A pending card never consumes another business's first trial. Once active,
  // the durable claim survives disconnect, cancellation and account re-linking.
  if (!previous && (input.activate || trial.status === "active")) await tx.job.create({ data: { id, organizationId: input.organizationId, type: TRIAL_BUSINESS_CLAIM_TYPE, status: "claimed", payload: { version: 1, provider: input.provider, externalIdHash: hash } } });
}
export async function claimExistingTrialBusinessesInTransaction(tx: Prisma.TransactionClient, organizationId: string, options: { activate: true }) {
  const connections = await tx.socialConnection.findMany({ where: { organizationId, provider: { in: [...providers] }, status: { in: ["connected", "linked"] }, externalId: { not: null } }, select: { provider: true, externalId: true } });
  const identities = [...new Map(connections.filter(c => c.externalId).map(c => [`${c.provider}:${c.externalId}`, c])).values()].sort((a, b) => `${a.provider}:${a.externalId}`.localeCompare(`${b.provider}:${b.externalId}`));
  for (const connection of identities) await assertAndClaimTrialBusinessInTransaction(tx, { organizationId, provider: connection.provider, externalId: connection.externalId!, ...options });
}
/** Run only after the connection-save transaction has rolled back. */
export async function rejectTrialBusinessAfterRollback(organizationId: string) {
  const { rejectManagedTrialAndCancel } = await import("@/lib/billing/trial-stripe");
  await rejectManagedTrialAndCancel(organizationId, "social_business_used");
}
