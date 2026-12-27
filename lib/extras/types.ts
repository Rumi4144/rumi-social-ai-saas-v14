import type { TrialPublicState, TrialSlotKey } from "@/lib/billing/trial-types";
import type { ExtraKind, PresenterChoice, PresenterDelivery } from "./catalog";
import type { WeeklyItem, WeeklyManifest } from "../weekly/types";
export type ExtraRequest = { requestId: string; brandId: string; kind: ExtraKind; brief: string; productId?: string; productImage?: string; productName?: string; multiShot?: boolean; characterImage?: string; presenterId?: string; delivery?: PresenterDelivery; presenter?: PresenterChoice; expectedCredits: number };
export type ExtraManifest = WeeklyManifest & { trialSlotKey?:TrialSlotKey; trialAccessId?:string; extraKind: ExtraKind; brief: string; productId?: string; productImage?: string; productName?: string; multiShot?: boolean; characterImage?: string; presenterId?: string; delivery?: PresenterDelivery; presenter?: PresenterChoice; fingerprint: string; providerBudgetUsd?: number };
export type ExtraSummary = { id: string; kind: ExtraKind; title: string; createdAt: string; status: string; error: string | null; nextJobId: string | null; pendingJobs: number; item: WeeklyItem | null };
export type ExtrasResponse = {
  trial?:TrialPublicState; organizationId: string; canManage: boolean; availableCredits: number; canCreate: boolean; reason: string | null;
  multiShotConfigured: boolean;
  brands: Array<{id: string; name: string; products: Array<{id: string; name: string; imageUrl:string; reelAvailable: boolean}>}>;
  configured: Record<ExtraKind, boolean>; extras: ExtraSummary[];
};
