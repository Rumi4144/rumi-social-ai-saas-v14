export type TrialSlotKey = "image1" | "image2" | "reel" | "video" | "presenter";
export type TrialSlot = { key: TrialSlotKey; day: number; credits: number; unlocked: boolean; used: boolean; jobId: string | null };
export type TrialGuideState = {
  organizationId: string; checkoutReady?: boolean; managed: boolean; status: "legacy" | "awaiting_card" | "active" | "expired" | "canceled" | "rejected" | "invalid" | "paid";
  paid: boolean; startsAt: string | null; expiresAt: string | null; day: number | null; credits: number;
  dailyLimitUsed: boolean; nextCreationAt: string | null;
  slots: TrialSlot[]; videoSources: {id:string;brandId:string|null;label:string;imageUrl:string}[]; videoConfigured: boolean;
  scheduling: {used:number;limit:number;remaining:number};
};
export function trialDate(value: string | null) {
  if (!value || Number.isNaN(Date.parse(value))) return "Not yet available";
  return new Date(value).toLocaleString(undefined, {year:"numeric",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZone:"America/New_York",timeZoneName:"short"});
}

export function readTrialGuide(value: unknown): TrialGuideState {
  const trial=value as TrialGuideState;
  const keys:TrialSlotKey[]=["image1","image2","reel","video","presenter"];
  const statuses=["legacy","awaiting_card","active","expired","canceled","rejected","invalid","paid"];
  const date=(input:unknown)=>input===null||typeof input==="string"&&!Number.isNaN(Date.parse(input));
  if(!trial||typeof trial.organizationId!=="string"||!trial.organizationId||typeof trial.managed!=="boolean"||typeof trial.paid!=="boolean"||!statuses.includes(trial.status)||!(trial.day===null||Number.isInteger(trial.day)&&trial.day>=1&&trial.day<=5)||trial.status==="active"&&(!trial.startsAt||!trial.expiresAt||trial.day===null)||typeof trial.dailyLimitUsed!=="boolean"||!Number.isFinite(trial.credits)||!date(trial.startsAt)||!date(trial.expiresAt)||!date(trial.nextCreationAt)||!Array.isArray(trial.slots)||trial.slots.length!==5||new Set(trial.slots.map(slot=>slot.key)).size!==5||trial.slots.some(slot=>!keys.includes(slot.key)||typeof slot.used!=="boolean"||typeof slot.unlocked!=="boolean"||!Number.isInteger(slot.day)||slot.day<1||slot.day>5||!Number.isFinite(slot.credits)||slot.jobId!==null&&typeof slot.jobId!=="string")||!Array.isArray(trial.videoSources)||trial.videoSources.some(source=>typeof source.id!=="string"||typeof source.label!=="string"||typeof source.imageUrl!=="string")||typeof trial.videoConfigured!=="boolean"||!trial.scheduling||trial.scheduling.limit!==3||!Number.isFinite(trial.scheduling.used)||!Number.isFinite(trial.scheduling.remaining)) throw Error("Could not verify your trial status. Please retry.");
  return trial;
}
