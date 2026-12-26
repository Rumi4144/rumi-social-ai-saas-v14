export type BillingModeEnvironment = Record<string, string | undefined>;

/** Deployment intent is independent of NODE_ENV, which is also production in previews. */
export function expectedStripeLivemode(env: BillingModeEnvironment = process.env): boolean {
  const configured = env.STRIPE_BILLING_MODE?.trim();
  if (configured && configured !== "live" && configured !== "test") throw new Error("Invalid billing mode configuration");
  if (env.VERCEL_ENV === "production") {
    if (configured === "test") throw new Error("Production billing cannot use test mode");
    return true;
  }
  if (env.VERCEL_ENV === "preview" || env.VERCEL_ENV === "development") {
    if (configured === "live") throw new Error("Preview billing cannot use live mode");
    return false;
  }
  // Local and other staging environments default to test. A non-Vercel live
  // deployment must declare its intent instead of inheriting a live key by accident.
  return configured === "live";
}

export function stripeBillingConfigurationValid(env: BillingModeEnvironment = process.env): boolean {
  const keyMode = /^(?:sk|rk)_(live|test)_\S+$/.exec(env.STRIPE_SECRET_KEY?.trim() || "")?.[1];
  if (!keyMode) return false;
  try { return (keyMode === "live") === expectedStripeLivemode(env); }
  catch { return false; }
}

/** Use only after verifying a webhook signature or retrieving an object from Stripe. */
export function stripeObjectMatchesBillingMode(livemode: unknown, env: BillingModeEnvironment = process.env): boolean {
  if (!stripeBillingConfigurationValid(env) || typeof livemode !== "boolean") return false;
  return livemode === expectedStripeLivemode(env);
}
