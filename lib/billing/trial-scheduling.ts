import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { readManagedTrialAccess } from "@/lib/billing/trial";
import { TrialSchedulingError } from "@/lib/billing/trial-policy-errors";
export { TrialSchedulingError } from "@/lib/billing/trial-policy-errors";

export const TRIAL_SCHEDULE_CLAIM_TYPE = "TRIAL_SCHEDULE_CLAIM";
export const TRIAL_SCHEDULE_LIMIT = 3;
type Database = Pick<Prisma.TransactionClient, "job">;
export async function readTrialSchedulingUsage(organizationId: string, db: Database = prisma): Promise<{ used: number; limit: 3; remaining: number }> {
  const used = await db.job.count({ where: { organizationId, type: TRIAL_SCHEDULE_CLAIM_TYPE } });
  return { used, limit: TRIAL_SCHEDULE_LIMIT, remaining: Math.max(0, TRIAL_SCHEDULE_LIMIT - used) };
}
/** Call in the same transaction as the first delivery; cancellations do not reset a free-trial allowance. */
export async function reserveTrialSchedulingInTransaction(tx: Prisma.TransactionClient, input: { organizationId: string; contentItemId: string }) {
  await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "organizationId" = ${input.organizationId} FOR UPDATE`;
  const trial = await readManagedTrialAccess(input.organizationId, tx);
  if (!trial.managed || trial.paid) return;
  if (trial.status !== "active") throw new TrialSchedulingError("Your trial is not active. Choose a plan before scheduling another post.", "TRIAL_INACTIVE");
  const id = `trial-schedule-${createHash("sha256").update(JSON.stringify([input.organizationId, input.contentItemId])).digest("hex").slice(0, 40)}`;
  const existing = await tx.job.findFirst({ where: { id, organizationId: input.organizationId, type: TRIAL_SCHEDULE_CLAIM_TYPE } });
  if (existing) return;
  const usage = await readTrialSchedulingUsage(input.organizationId, tx);
  if (usage.remaining === 0) throw new TrialSchedulingError("Your trial includes scheduling three posts in total across your businesses. Choose a paid plan to schedule more.");
  await tx.job.create({ data: { id, organizationId: input.organizationId, type: TRIAL_SCHEDULE_CLAIM_TYPE, status: "reserved", payload: { version: 1, contentItemId: input.contentItemId } } });
}
