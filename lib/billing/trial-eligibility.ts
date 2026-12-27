import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";

export const TRIAL_PROGRAM = "five_day_daily_v1";
export const TRIAL_TERMS_VERSION = "five-day-daily-card-v1";
export const TRIAL_BILLING_ORGANIZATION = "__trial_billing__";
export const TRIAL_IDENTITY_TYPE = "TRIAL_IDENTITY_CLAIM";
export const TRIAL_CARD_TYPE = "TRIAL_CARD_METHOD";
export const TRIAL_CHECKOUT_TYPE = "TRIAL_CHECKOUT_PENDING";
export const TRIAL_RETRY_TYPE = "TRIAL_BILLING_RETRY";
export const identityHash = (value: string) => createHash("sha256").update(value).digest("hex");
export const trialCheckoutId = (organizationId: string) => `trial-checkout:${identityHash(organizationId).slice(0,40)}`;
export const trialCardId = (methodId: string) => `trial-card:${identityHash(methodId).slice(0,40)}`;
export const trialBillingEnabled = () => process.env.FIVE_DAY_TRIAL_ENABLED === "true";

export class TrialEligibilityError extends Error {
  constructor(public code: string, message = "This trial has already been used. Choose a paid plan or contact support.") { super(message); this.name = "TrialEligibilityError"; }
}
export class TrialCardPendingError extends Error {
  constructor() { super("Card confirmation is still arriving. Please check again shortly."); this.name = "TrialCardPendingError"; }
}
export function canonicalTrialEmail(email: string) {
  const [local, rawDomain] = email.trim().toLowerCase().split("@");
  if (!local || !rawDomain) throw new TrialEligibilityError("TRIAL_IDENTITY_INVALID", "Verify your email before starting the trial.");
  const domain = rawDomain === "googlemail.com" ? "gmail.com" : rawDomain;
  const mailbox = domain === "gmail.com" ? local.split("+")[0].replace(/\./g, "") : local;
  return `${mailbox}@${domain}`;
}

/** Called only for a signature-verified, mode-matched Stripe attachment event. */
export async function rememberTrialCardInTransaction(tx: Prisma.TransactionClient, input: {
  methodId: string; customerId: string; fingerprint?: string | null; methodType: string; livemode: boolean; eventId: string;
}) {
  if (!/^pm_[A-Za-z0-9_]+$/.test(input.methodId) || !/^cus_[A-Za-z0-9_]+$/.test(input.customerId)) throw new Error("Invalid card event identifiers");
  const cardHash = input.methodType === "card" && input.fingerprint && input.fingerprint.length <= 255
    ? identityHash(`rumi-trial-card-v1:${input.livemode ? "live" : "test"}:${input.fingerprint}`) : null;
  const payload = { version: 1, methodId: input.methodId, customerId: input.customerId, methodType: input.methodType, cardHash, livemode: input.livemode, eventId: input.eventId };
  return tx.job.upsert({ where: { id: trialCardId(input.methodId) }, update: { payload, status: "attached" }, create: {
    id: trialCardId(input.methodId), organizationId: TRIAL_BILLING_ORGANIZATION, type: TRIAL_CARD_TYPE, status: "attached", payload,
  } });
}
export async function readConfirmedTrialCard(tx: Prisma.TransactionClient, input: { methodId: string; customerId: string; livemode: boolean }) {
  const row = await tx.job.findFirst({ where: { id: trialCardId(input.methodId), organizationId: TRIAL_BILLING_ORGANIZATION, type: TRIAL_CARD_TYPE, status: "attached" } });
  if (!row) throw new TrialCardPendingError();
  const p = row.payload as { version?: number; methodId?: string; customerId?: string; methodType?: string; cardHash?: string | null; livemode?: boolean };
  if (p.version !== 1 || p.methodId !== input.methodId || p.customerId !== input.customerId || p.livemode !== input.livemode) throw new TrialEligibilityError("TRIAL_CARD_MISMATCH", "The card does not match this trial checkout.");
  if (p.methodType !== "card" || !p.cardHash || !/^[a-f0-9]{64}$/.test(p.cardHash)) throw new TrialEligibilityError("TRIAL_CARD_REQUIRED", "A payment card is required for this trial.");
  return p.cardHash;
}

/** The deterministic claims and credit grant commit together; disconnecting never deletes them. */
export async function claimTrialIdentityInTransaction(tx: Prisma.TransactionClient, input: {
  organizationId: string; userId: string; email: string; cardHash: string; subscriptionId: string; now?: Date;
}) {
  if (!/^[a-f0-9]{64}$/.test(input.cardHash)) throw new TrialEligibilityError("TRIAL_CARD_INVALID", "Card confirmation needs review.");
  const identities = { user: input.userId, email: canonicalTrialEmail(input.email), card: input.cardHash };
  for (const kind of ["user", "email", "card"] as const) {
    const id = `trial-identity:${kind}:${identityHash(identities[kind]).slice(0,40)}`;
    const created = { version: 1, kind, organizationId: input.organizationId, userId: input.userId, subscriptionId: input.subscriptionId, claimedAt: (input.now || new Date()).toISOString() };
    // A nonempty update lets Prisma use PostgreSQL ON CONFLICT. Empty updates
    // can become a read/create race before the ownership lock is acquired.
    await tx.job.upsert({ where: { id }, update: { status: "claimed" }, create: { id, organizationId: TRIAL_BILLING_ORGANIZATION, type: TRIAL_IDENTITY_TYPE, status: "claimed", payload: created } });
    await tx.$queryRaw`SELECT id FROM "Job" WHERE id = ${id} FOR UPDATE`;
    const row = await tx.job.findUniqueOrThrow({ where: { id } });
    const p = row.payload as { organizationId?: string; userId?: string; subscriptionId?: string };
    if (row.type !== TRIAL_IDENTITY_TYPE || row.organizationId !== TRIAL_BILLING_ORGANIZATION || p.organizationId !== input.organizationId || p.userId !== input.userId || p.subscriptionId !== input.subscriptionId) throw new TrialEligibilityError(`TRIAL_${kind.toUpperCase()}_USED`);
  }
}
