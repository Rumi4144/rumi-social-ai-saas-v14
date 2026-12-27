import type Stripe from "stripe";

export const TRIAL_CHECKOUT_API_VERSION = "2026-12-16.endive";
// Link is controlled separately with wallet_options; Stripe rejects it in this list.
export const TRIAL_EXCLUDED_METHODS = ["acss_debit", "affirm", "afterpay_clearpay", "amazon_pay", "au_becs_debit", "bacs_debit", "bancontact", "blik", "cashapp", "eps", "klarna", "mb_way", "pay_by_bank", "paypal", "pix", "satispay", "sepa_debit", "us_bank_account"];
export type TrialPaymentMethodSettings = {
  excluded_payment_method_types: string[];
  wallet_options: { link: { display: "never" } };
  integration_identifier: string;
};

/** Stripe retains `link` in the computed method list even when its UI is hidden. */
export function trialSessionCollectsOnlyCards(session: Pick<Stripe.Checkout.Session, "payment_method_types"> & { wallet_options?: { link?: { display?: string } } | null }) {
  const methods = session.payment_method_types;
  if (!Array.isArray(methods) || !methods.includes("card") || methods.some(method => method !== "card" && method !== "link")) return false;
  return !methods.includes("link") || session.wallet_options?.link?.display === "never";
}
