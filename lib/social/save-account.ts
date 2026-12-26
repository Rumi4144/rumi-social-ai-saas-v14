import { prisma } from "@/lib/prisma";
import { socialAccountForSave } from "@/lib/billing/workspace-limits";

/** Reauthorization updates only the same external account, never another channel. */
export async function saveProviderAccount(organizationId: string, provider: "youtube" | "tiktok", externalId: string, accountName: string, encryptedToken: string, actorIsSuperAdmin = false) {
  if (!externalId || !encryptedToken) throw new Error("ACCOUNT_IDENTITY_REQUIRED");
  return prisma.$transaction(async tx => {
    const existing = await socialAccountForSave(tx, organizationId, provider, externalId, actorIsSuperAdmin);
    const data = { accountName, status: "connected", encryptedToken };
    if (existing) return tx.socialConnection.update({ where: { id: existing.id }, data });
    return tx.socialConnection.create({ data: { organizationId, provider, externalId, ...data } });
  });
}
