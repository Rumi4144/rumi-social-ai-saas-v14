import { WEEKLY_CREDIT_COST } from "../billing/packages";
import { presenterCost, PRESENTER_DELIVERIES } from "../presenter/plan";

const preparation = WEEKLY_CREDIT_COST.packCopy + WEEKLY_CREDIT_COST.postPreparation;
export const extraOptions = {
  ad: { label: "Image post", description: "A branded design and caption.", credits: preparation },
  reel: { label: "Extra reel", description: "Three scenes, music and short captions · 15 seconds.", credits: preparation + WEEKLY_CREDIT_COST.motionReelCompletion },
  presenter: { label: "Talking presenter", description: "An AI presenter speaking your short script.", credits: 30 },
} as const;
export type ExtraKind = keyof typeof extraOptions;
export const MULTISHOT_PRESENTER_CREDITS = presenterCost(15, false);
export const presenterChoices = { alex: { name: "Alex", image: "/presenters/extra-alex.png", voice: "Wise_Woman" }, morgan: { name: "Morgan", image: "/presenters/extra-morgan.png", voice: "Friendly_Person" } } as const;
export type PresenterChoice = keyof typeof presenterChoices;
export const PRESENTER_SCRIPT_LIMIT = 180;
export const PRESENTER_WORD_LIMIT = 35;
export const PRESENTER_DELIVERY_LABELS:Record<keyof typeof PRESENTER_DELIVERIES,string>={natural:"Natural English",spanish:"Light Spanish accent · English",relaxed:"Relaxed English",british:"British English",australian:"Australian English",french:"Light French accent · English",persian:"Persian accent · English",cowboy:"Southern American accent · English",newyork:"New York accent · English"};
export type PresenterDelivery=keyof typeof PRESENTER_DELIVERIES;
