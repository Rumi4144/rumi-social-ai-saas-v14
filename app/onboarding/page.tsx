"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { INDUSTRIES } from "@/lib/industries";

type WebsiteReview = { reviewId: string; website: string; logoUrl: string | null; products: { name: string; sourceUrl: string; photoCount: number }[]; warnings: string[] };
const fieldStyle = { display: "grid", gap: 8 };
const inputStyle = { width: "100%", minWidth: 0 };
const noticeStyle = { margin: "0 0 16px", padding: "14px 16px", borderRadius: 14, background: "#edf7f2", color: "#145a48", fontSize: 14, lineHeight: 1.55, maxWidth: 900 } as const;
const warnStyle = { ...noticeStyle, background: "#fff5df", color: "#75501d" } as const;
const alertStyle = { ...noticeStyle, background: "#fff0e9", color: "#783720" } as const;

export default function OnboardingPage() {
  const router = useRouter();
  const [brand, setBrand] = useState(""), [website, setWebsite] = useState("");
  const [description, setDescription] = useState(""), [industry, setIndustry] = useState(""), [targetAudience, setAudience] = useState("");
  const [busy, setBusy] = useState<"read" | "save" | null>(null), [message, setMessage] = useState("");
  const [review, setReview] = useState<WebsiteReview | null>(null), [canManage, setCanManage] = useState(false), [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    fetch("/api/onboarding/profile", { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error(response.status === 401 ? "Sign in to set up your business." : "Could not load your business. Refresh to try again.");
      const data = await response.json(); if (!active) return;
      if (data.brand?.onboardingCompleted) { router.replace("/dashboard"); return; }
      setBrand(data.brand?.name || ""); setWebsite(data.brand?.websiteUrl || ""); setDescription(data.brand?.description || "");
      setIndustry(data.brand?.industry || ""); setAudience(data.brand?.targetAudience || ""); setCanManage(data.canManage === true);
    }).catch(error => { if (active) setMessage(error.message); }).finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, []);
  function changedWebsite(value: string) { setWebsite(value); setReview(null); }
  async function readWebsite() {
    setBusy("read"); setMessage(""); setReview(null);
    try {
      const response = await fetch("/api/onboarding/website", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ brand: brand.trim(), website: website.trim() }) });
      const data = await response.json(); if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Could not read this website.");
      setWebsite(data.website); setReview(data);
      setDescription(current => current || data.suggestions.description); setIndustry(current => current || data.suggestions.industry); setAudience(current => current || data.suggestions.targetAudience);
      setMessage("Website read. Review your business details, then continue to your first week.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not read this website. You can add the details yourself."); }
    finally { setBusy(null); }
  }
  async function finish(event: React.FormEvent) {
    event.preventDefault(); setBusy("save"); setMessage("");
    try {
      const response = await fetch("/api/onboarding/complete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ brand: brand.trim(), website: website.trim(), websiteReviewId: review?.reviewId, description: description.trim(), industry, targetAudience: targetAudience.trim() }) });
      const data = await response.json(); if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Could not save your business.");
      router.push("/dashboard"); router.refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save your business."); }
    finally { setBusy(null); }
  }
  return <>
    <section className="hero v2"><div><div className="eyebrow">WELCOME TO RUMI SOCIAL AI</div><h1>Your first week starts here.</h1>
      <p>Add your website and business name. We can collect your actual logo and product photos, then prepare a week for you to review.</p></div></section>
    {!loaded && <p role="status" style={noticeStyle}>Loading your business…</p>}
    {loaded && !canManage && message === "Sign in to set up your business." && (
      <section style={warnStyle} role="status">
        <strong style={{ display: "block", marginBottom: 6 }}>Sign in to set up your business</strong>
        <p style={{ margin: 0 }}>
          Your first week starts after a short business setup.{" "}
          <a href="/login">Sign in</a>
          {" · "}
          <a href="/signup">Start free</a>
          {" · "}
          <a href="/contact">Contact</a>
        </p>
      </section>
    )}
    {loaded && !canManage && message !== "Sign in to set up your business." && (
      <section style={warnStyle} role="status">
        <strong style={{ display: "block", marginBottom: 6 }}>Waiting on workspace setup</strong>
        <p style={{ margin: 0 }}>
          Ask your workspace owner to finish setup, then you can review posts together.{" "}
          <a href="/dashboard">Return to This Week</a>
          {" · "}
          <a href="/contact">Contact support</a>
        </p>
      </section>
    )}
    <form onSubmit={finish} className="card" style={{ marginTop: 24, maxWidth: 900 }}>
      <fieldset disabled={!loaded || !canManage || Boolean(busy)} style={{ border: 0, padding: 0, display: "grid", gap: 20, minWidth: 0 }}>
        <label style={fieldStyle} htmlFor="onboarding-brand">
          Business name
          <input
            id="onboarding-brand"
            style={inputStyle}
            value={brand}
            onChange={(event) => {
              setBrand(event.target.value);
              setReview(null);
            }}
            autoComplete="organization"
            minLength={2}
            maxLength={160}
            required
            placeholder="Your business name"
          />
        </label>
        <label style={fieldStyle} htmlFor="onboarding-website">
          Business website
          <input
            id="onboarding-website"
            style={inputStyle}
            value={website}
            onChange={(event) => changedWebsite(event.target.value)}
            autoComplete="url"
            maxLength={2000}
            inputMode="url"
            placeholder="https://yourbusiness.com"
          />
          <small>No website yet? Add a short description below.</small>
        </label>
        <div><button type="button" onClick={readWebsite} disabled={!website.trim() || brand.trim().length < 2}>{busy === "read" ? "Reading your website…" : "Read my website"}</button></div>
        {review && <section style={{ padding: 20, background: "#eef7f2", borderRadius: 16, border: "1px solid #cfe0d7" }}>
          <h2 style={{ marginTop: 0 }}>What we found on your website</h2>
          {review.logoUrl && <img src={review.logoUrl} alt={`${brand} logo found on the website`} style={{ maxWidth: 220, maxHeight: 100, objectFit: "contain", background: "white", padding: 12, borderRadius: 8 }} />}
          <p>{review.products.length} {review.products.length === 1 ? "product" : "products"} found · {review.products.reduce((sum, product) => sum + product.photoCount, 0)} original product photos.</p>
          {review.products.length > 0 && <ul>{review.products.slice(0, 5).map(product => <li key={product.sourceUrl}>{product.name} · {product.photoCount} photos</li>)}</ul>}
          {review.warnings.map(warning => <p key={warning} style={{ ...warnStyle, marginTop: 10 }}>{warning}</p>)}
        </section>}
        <label style={fieldStyle} htmlFor="onboarding-description">
          What do you offer? <small>(optional with a website)</small>
          <textarea
            id="onboarding-description"
            style={inputStyle}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={8000}
            rows={4}
            placeholder="What you sell or help people with, and what makes your business different."
          />
        </label>
        <details>
          <summary>Additional business details (optional)</summary>
          <div style={{ display: "grid", gap: 18, marginTop: 18 }}>
            <label style={fieldStyle} htmlFor="onboarding-industry">
              Industry
              <select
                id="onboarding-industry"
                style={inputStyle}
                value={industry}
                onChange={(event) => setIndustry(event.target.value)}
              >
                <option value="">Choose an industry</option>
                {INDUSTRIES.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label style={fieldStyle} htmlFor="onboarding-customers">
              Your customers
              <textarea
                id="onboarding-customers"
                style={inputStyle}
                value={targetAudience}
                onChange={(event) => setAudience(event.target.value)}
                rows={3}
                maxLength={4000}
                placeholder="Who should these posts speak to?"
              />
            </label>
          </div>
        </details>
        <p>Your weekly posts are prepared for you. Approve each post, then download it or send it to your connected accounts. Finished media also appears in Library.</p>
        <button type="submit" className="button" disabled={brand.trim().length < 2 || (!website.trim() && description.trim().length < 10)}>{busy === "save" ? "Saving your business…" : "Continue to my first week"}</button>
      </fieldset>
      {message && message !== "Sign in to set up your business." && (
        <>
          <p
            role={/could not|failed|try again|error/i.test(message) ? "alert" : "status"}
            style={{
              marginTop: 18,
              ...(/could not|failed|try again|error/i.test(message) ? alertStyle : noticeStyle),
            }}
          >
            {message}
          </p>
          {/could not|failed|try again|error/i.test(message) && (
            <p style={{ marginTop: 10, ...noticeStyle }}>
              <a href="/brand">Open Brand Brain</a>
              {" · "}
              <a href="/contact">Contact support</a>
            </p>
          )}
        </>
      )}
      {busy === "read" && <p role="status" style={{ ...noticeStyle, marginTop: 18 }}>Collecting website information and original images. This can take a minute.</p>}
    </form>
    <p style={{ marginTop: 28 }}>
      <a href="/dashboard">← This Week</a>
      {" · "}
      <a href="/brand">Brand Brain</a>
      {" · "}
      <a href="/library">Library</a>
      {" · "}
      <a href="/contact">Contact</a>
    </p>
  </>;
}
