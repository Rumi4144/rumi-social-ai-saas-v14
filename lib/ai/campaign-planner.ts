import OpenAI from "openai";
import campaignSchema from "./campaign-schema.json";
import { z } from "zod";

export const campaignDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const adLayouts = ["product_hero", "detail_macro", "lifestyle", "in_use", "feature_spec", "service_moment", "abstract_ripple"] as const;

const wordCount = (value: string) => value.trim().split(/\s+/).filter(Boolean).length;
const DayPlanSchema = z.object({
  day: z.enum(campaignDays),
  postType: z.enum(adLayouts),
  fluxPrompt: z.string().min(80).max(1800),
  headline: z.string().max(42).regex(/^[A-Z0-9'’& -]+$/).refine(value => {
    const count = wordCount(value);
    return count >= 2 && count <= 3;
  }),
  subheadline: z.string().max(100).refine(value => wordCount(value) >= 5 && wordCount(value) <= 8),
  badgeText: z.string().max(48).refine(value => wordCount(value) >= 2 && wordCount(value) <= 4),
  caption: z.string().min(20).max(1800),
});
export const CampaignPlanSchema = z.object({
  days: z.array(DayPlanSchema).length(7),
});
export type CampaignDayPlan = z.infer<typeof DayPlanSchema>;
export type CampaignPlan = z.infer<typeof CampaignPlanSchema>;

export type CampaignBrief = {
  businessName: string;
  industry: string;
  servicesOrProducts: string;
  brandVoice: string;
  productImageUrls?: string[];
};

const BASE_ART_DIRECTION = [
  "Create a vertical 4:5 premium commercial photograph with cinematic, dark-luxury studio lighting.",
  "Use warm amber and golden spotlights, deep but detailed shadows, soft bokeh depth, and luminous golden concentric soundwave or energy ripples radiating from the central subject.",
  "Keep the upper third visually quiet with clean negative space for a later typography overlay.",
  "The image must contain absolutely no text, letters, numbers, logos, labels, signs, watermark, signature, or interface elements.",
  "Photorealistic materials and believable light. Preserve the true identity, proportions, construction, color, and visible details of any supplied product reference.",
].join(" ");

function visualApproach(day: typeof campaignDays[number], type: typeof adLayouts[number]) {
  const layouts: Record<typeof adLayouts[number], string> = {
    product_hero: "Show the complete physical product as the clear hero, with room around its silhouette and a three-quarter camera angle.",
    detail_macro: "Use an expressive close-up of a real product detail, or for a service business a meaningful human gesture or relevant environmental detail; use shallow depth of field and keep the golden ripples subtle.",
    lifestyle: "Show a believable person in a relevant everyday environment; capture a candid, emotionally grounded moment that fits the business type.",
    in_use: "Show the product or service in action, with anatomically natural hands and credible contact with objects; prioritize the visible action.",
    feature_spec: "Build a clean product composition that makes one verified feature visually understandable; keep the product legible and avoid adding graphic labels.",
    service_moment: "For a service business, show a respectful, believable human moment related to the service, without implying a real customer, testimonial, treatment result, or guaranteed outcome.",
    abstract_ripple: "Use a refined conceptual composition with a relevant real subject and golden concentric ripples; avoid arbitrary props and avoid making a symbolic object look like a real service outcome.",
  };
  return `${day}: ${layouts[type]}`;
}

export async function planSevenDayCampaign(brief: CampaignBrief): Promise<CampaignPlan> {
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY_MISSING");
  const cleanBrief = {
    businessName: brief.businessName.trim().slice(0, 160),
    industry: brief.industry.trim().slice(0, 160),
    servicesOrProducts: brief.servicesOrProducts.trim().slice(0, 2000),
    brandVoice: brief.brandVoice.trim().slice(0, 600),
    productImageUrls: (brief.productImageUrls || []).slice(0, 8),
  };
  if (!cleanBrief.businessName || !cleanBrief.industry || !cleanBrief.servicesOrProducts) {
    throw new Error("BUSINESS_BRIEF_INCOMPLETE");
  }

  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 1, timeout: 60000 });
  const response = await client.chat.completions.create({
    model: process.env.CAMPAIGN_PLANNER_MODEL || "gpt-4o-mini",
    temperature: 0.7,
    response_format: { type: "json_schema", json_schema: { name: "seven_day_campaign", strict: true, schema: campaignSchema } },
    messages: [
      {
        role: "system",
        content: [
          "You are a senior commercial art director and social copywriter.",
          "Return exactly seven plans in weekday order Mon, Tue, Wed, Thu, Fri, Sat, Sun.",
          "Use the supplied facts only. Do not invent product specs, prices, credentials, treatment outcomes, guarantees, testimonials, partnerships, or availability.",
          "Choose different suitable layouts across the week. Use product layouts for physical products and human/service layouts for service businesses.",
          "Keep the headline 2–3 words in ALL CAPS, the subheadline 5–8 words, and the badge 2–4 words.",
          "Captions must suit the brand voice and make no unsupported claims.",
          "Every fluxPrompt must include the complete required art direction below, adapted to the subject and business.",
          BASE_ART_DIRECTION,
        ].join("\n"),
      },
      {
        role: "user",
        content: JSON.stringify({
          business: cleanBrief,
          layoutsByDay: (() => {
            const profile = `${cleanBrief.industry} ${cleanBrief.servicesOrProducts}`.toLowerCase();
            const serviceBusiness = /hypno|therap|counsel|coach|consult|wellness|healthcare|legal|accounting|financial advice|home service|salon|clinic|dentist|education/.test(profile);
            const serviceLayouts: (typeof adLayouts)[number][] = ["service_moment", "lifestyle", "detail_macro", "abstract_ripple", "in_use", "service_moment", "lifestyle"];
            const productLayouts: (typeof adLayouts)[number][] = ["product_hero", "detail_macro", "lifestyle", "in_use", "feature_spec", "product_hero", "abstract_ripple"];
            const layouts = serviceBusiness ? serviceLayouts : productLayouts;
            return campaignDays.map((day, index) => visualApproach(day, layouts[index]));
          })(),
          exactRequirements: {
            artDirection: BASE_ART_DIRECTION,
            zeroTextInRawImage: true,
            layout: "4:5 portrait",
            upperThirdNegativeSpace: true,
          },
        }),
      },
    ],
  });
  const content = response.choices[0]?.message.content;
  if (typeof content !== "string") throw new Error("CAMPAIGN_PLAN_EMPTY");
  let decoded: unknown;
  try { decoded = JSON.parse(content); } catch { throw new Error("CAMPAIGN_PLAN_INVALID_JSON"); }
  const plan = CampaignPlanSchema.parse(decoded);
  if (plan.days.some((entry, index) => entry.day !== campaignDays[index])) {
    throw new Error("CAMPAIGN_PLAN_DAY_ORDER_INVALID");
  }
  return plan;
}
