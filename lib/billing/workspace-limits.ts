import type { Prisma } from "@prisma/client";
import { weeklyPackageSpec } from "@/lib/billing/packages";
import { assertAndClaimTrialBusinessInTransaction } from "@/lib/billing/trial-business";

export const SOCIAL_ACCOUNT_LIMIT_MESSAGE = "This business has reached its plan’s connected-account limit. Disconnect an account or review Plans & credits before adding or restoring another account.";
export class WorkspacePlanLimitError extends Error {
  constructor(public resource: "social_accounts" | "clients", message: string) { super(message); }
}

const accountProviders = ["facebook", "instagram", "youtube", "tiktok", "x", "google_business"] as const;
type AccountProvider = typeof accountProviders[number];

async function lockWorkspace(tx: Prisma.TransactionClient, organizationId: string) {
  // All providers and client-link additions share the same transaction lock.
  // Read the existing identity and count only after this lock, including when
  // two different providers finish authorization at the same time.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId}))`;
}

async function packageFor(tx: Prisma.TransactionClient, organizationId: string, resource: "social_accounts" | "clients") {
  const subscription = await tx.subscription.findUnique({ where: { organizationId } });
  if (!subscription) throw new WorkspacePlanLimitError(resource, "This business needs a plan before adding connections or client workspaces. Review Plans & credits.");
  return weeklyPackageSpec(subscription.plan, subscription.status);
}

/** Reauthorizes an already-counted identity even after a downgrade.
 * Restoring disconnected history consumes a slot but keeps the same row ID.
 * actorIsSuperAdmin must come from verified server-side identity, never input.
 * Call inside the transaction that creates/updates the returned account.
 */
export async function socialAccountForSave(tx: Prisma.TransactionClient, organizationId: string, provider: AccountProvider, externalId: string, actorIsSuperAdmin = false, connectionId?: string | null) {
  await lockWorkspace(tx, organizationId);
  const existing = await tx.socialConnection.findFirst({ where: { organizationId, provider, ...(connectionId ? { id: connectionId } : { externalId }) } });
  if (existing && existing.externalId !== externalId) throw new Error("CONNECTION_CHANGED");
  await assertAndClaimTrialBusinessInTransaction(tx, { organizationId, provider, externalId });
  if (actorIsSuperAdmin || (existing && ["connected", "linked"].includes(existing.status))) return existing;
  const spec = await packageFor(tx, organizationId, "social_accounts");
  const count = await tx.socialConnection.count({ where: { organizationId, provider: { in: [...accountProviders] }, status: { in: ["connected", "linked"] } } });
  // Developer app configuration and administrator-only TikTok test accounts
  // are not connected customer accounts. Disconnected history uses no slot.
  if (count >= spec.socialAccounts) throw new WorkspacePlanLimitError("social_accounts", SOCIAL_ACCOUNT_LIMIT_MESSAGE);
  return existing;
}

/** Existing active client shortcuts remain editable after a downgrade. */
export async function clientLinkForSave(tx: Prisma.TransactionClient, agencyOrganizationId: string, clientOrganizationId: string, actorIsSuperAdmin = false) {
  await lockWorkspace(tx, agencyOrganizationId);
  const existing = await tx.clientWorkspace.findUnique({ where: { agencyOrganizationId_clientOrganizationId: { agencyOrganizationId, clientOrganizationId } } });
  if (existing?.status === "active" || actorIsSuperAdmin) return existing;
  const spec = await packageFor(tx, agencyOrganizationId, "clients");
  const count = await tx.clientWorkspace.count({ where: { agencyOrganizationId, status: "active" } });
  if (count >= spec.clients) throw new WorkspacePlanLimitError("clients", spec.clients
    ? "This business has reached its plan’s client-workspace limit. Unlink a client or review Plans & credits."
    : "This plan does not include linked client workspaces. Review Plans & credits.");
  return existing;
}
