export type TrialSlotKey = "image1" | "image2" | "reel" | "video" | "presenter";
export type TrialSlotView = { key:TrialSlotKey; day:number; credits:number; unlocked:boolean; used:boolean; jobId:string|null };
export type TrialPublicState = { managed:boolean; status:"legacy"|"awaiting_card"|"active"|"expired"|"canceled"|"rejected"|"invalid"|"paid"; paid:boolean; day:number|null; startsAt:string|null; expiresAt:string|null; dailyLimitUsed:boolean; nextCreationAt:string|null; slots:TrialSlotView[] };
export type TrialGuideResponse = TrialPublicState & { organizationId:string; checkoutReady?:boolean; credits:number; videoConfigured:boolean; scheduling:{used:number;limit:3;remaining:number}; videoSources:Array<{id:string;brandId:string|null;label:string;imageUrl:string}> };
