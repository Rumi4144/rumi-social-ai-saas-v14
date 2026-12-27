"use client";
import { useState } from "react";
export default function BillingAction({ plan, portal = false, disabled = false, trial = false, monthlyPriceUsd, planLabel, children }: { plan?: string; portal?: boolean; disabled?: boolean; trial?: boolean; monthlyPriceUsd?: number; planLabel?: string; children: React.ReactNode }) {
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function open() {
    if (busy || disabled || trial && (!acknowledged || !monthlyPriceUsd || portal)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(portal ? "/api/billing/portal" : "/api/billing/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: portal ? undefined : JSON.stringify({ plan, ...(trial ? {trial:true,acknowledgeTrial:true} : {}) }) });
      const data = await response.json();
      if (!response.ok || !data.url) throw new Error(data.error || "Checkout is unavailable.");
      const destination = new URL(data.url);
      const trialReturn = trial && !portal && destination.origin === window.location.origin && destination.pathname === "/trial" && ["", "?checkout=return"].includes(destination.search) && !destination.hash;
      const stripeDestination = destination.protocol === "https:" && ["checkout.stripe.com", "billing.stripe.com"].includes(destination.hostname);
      if (destination.username || destination.password || (!trialReturn && !stripeDestination)) throw new Error("Invalid billing link.");
      window.location.assign(destination.href);
    } catch (error) { setError(error instanceof Error ? error.message : "Checkout is unavailable."); setBusy(false); }
  }
  return <>{trial && <><p>$0 subscription charge for five days. {planLabel || "Your selected plan"} then renews at ${monthlyPriceUsd}/month in USD before applicable tax unless you cancel before the trial ends. The exact end date appears after activation.</p><label><input type="checkbox" checked={acknowledged} disabled={disabled||busy} onChange={event=>setAcknowledged(event.target.checked)}/> I agree to the five-day card-required trial and automatic ${monthlyPriceUsd}/month renewal unless I cancel. <a href="/terms">Trial and refund terms</a>.</label></>}<button type="button" className="button" disabled={disabled || busy || trial && !acknowledged} onClick={open}>{busy ? "Opening…" : children}</button>{error && <p role="alert">{error} You can <a href="/billing">review billing options</a>, open <a href="/usage">Credit activity</a>, or <a href="/contact">contact support</a>.</p>}</>;
}
