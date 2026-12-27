"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { INDUSTRIES } from "@/lib/industries";
import SignupChallenge from "./signup-challenge";

type Protection = {
  mode: "local" | "protected" | "unavailable";
  siteKey?: string;
};

const FIELDS = [
  ["name", "Your name", "text", "name", 100],
  ["email", "Email", "email", "email", 254],
  ["organization", "Business / agency name", "text", "organization", 150],
  ["password", "Password", "password", "new-password", 72],
] as const;

export default function Signup() {
  const [protection, setProtection] = useState<Protection | null>(null);
  const [challenge, setChallenge] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [sent, setSent] = useState(false);
  const [f, setF] = useState({
    name: "",
    email: "",
    password: "",
    organization: "",
    industry: "",
  });

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/auth/register", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw Error();
        setProtection(await response.json());
      })
      .catch((error) => {
        if (error.name !== "AbortError") setProtection({ mode: "unavailable" });
      });
    return () => controller.abort();
  }, []);

  async function go(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg("Sending your verification email…");
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...f, challenge }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw Error(typeof result.error === "string" ? result.error : "Please check your information.");
      }
      setSent(true);
      setMsg(
        result.message ||
          "Check your inbox and spam folder for a verification link. Your account will be ready after you confirm your email.",
      );
      setF((value) => ({ ...value, password: "" }));
      setChallenge("");
      setAttempt((value) => value + 1);
    } catch (error) {
      setMsg(error instanceof Error ? error.message : "Could not create account.");
      setChallenge("");
      setAttempt((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="loginwrap">
      <div className="loginbox">
        <Link href="/" className="login-brand">
          <img src="/icons/icon-32.png" alt="" width={36} height={36} />
          Rumi Social AI
        </Link>
        <div className="eyebrow">START FREE</div>

        {sent ? (
          <>
            <h1>Check your email to continue.</h1>
            <p>
              We sent a verification link{f.email ? ` to ${f.email}` : ""}. Open it to finish signup, then sign in and choose your trial plan.
            </p>
            <p className="status" role="status" aria-live="polite">
              {msg}
            </p>
            <ol className="signup-next">
              <li>Open the verification email</li>
              <li>Confirm your email</li>
              <li>Sign in, choose a monthly plan and confirm your card</li>
            </ol>
            <Link className="button" href="/login">
              Go to sign in
            </Link>
            <p>
              Need another link?{" "}
              <button type="button" className="textlink" onClick={() => setSent(false)}>
                Resend from the signup form
              </button>
              . Links expire after 30 minutes.
            </p>
            <p>
              <Link href="/contact">Contact</Link>
              {" · "}
              <Link href="/">Back to the homepage</Link>
            </p>
          </>
        ) : (
          <form onSubmit={go}>
            <h1>Start your five-day trial.</h1>
            <p>
              Verify your email, then sign in and choose a monthly plan to activate your trial with a card. You receive 100 one-time credits with one guided creation each day for five days. You approve every post before anything goes live.
            </p>

            <p>No subscription charge during the first five days. Your selected plan then starts automatically unless you cancel before the trial ends. Plans are $19, $39, $79 or $199 per month in USD before applicable tax; you review the selected price before confirming your card.</p>
            {FIELDS.map(([key, label, type, autoComplete, maxLength]) => (
              <label key={key} htmlFor={`signup-${key}`}>
                {label}
                <input
                  id={`signup-${key}`}
                  type={type}
                  autoComplete={autoComplete}
                  value={f[key]}
                  onChange={(e) => setF({ ...f, [key]: e.target.value })}
                  minLength={key === "password" ? 8 : undefined}
                  maxLength={maxLength}
                  required
                  autoFocus={key === "name"}
                />
                {key === "password" ? <span className="field-hint">At least 8 characters.</span> : null}
              </label>
            ))}

            <label htmlFor="signup-industry">
              Business industry
              <select
                id="signup-industry"
                value={f.industry}
                onChange={(e) => setF({ ...f, industry: e.target.value })}
                required
              >
                <option value="">Choose your industry</option>
                {INDUSTRIES.map((industry) => (
                  <option key={industry} value={industry}>
                    {industry}
                  </option>
                ))}
              </select>
            </label>
            <p>Your industry helps tailor your reel designs and music. You can change it later.</p>

            {protection?.mode === "protected" && protection.siteKey && (
              <SignupChallenge key={attempt} siteKey={protection.siteKey} onToken={setChallenge} />
            )}
            {protection?.mode === "unavailable" && (
              <p role="alert">
                Signup is temporarily unavailable.{" "}
                <Link href="/contact">Contact us</Link> if you need help.
              </p>
            )}

            <button
              className="button"
              disabled={
                busy ||
                !protection ||
                protection.mode === "unavailable" ||
                (protection.mode === "protected" && !challenge)
              }
            >
              {busy ? "Sending…" : "Send verification email"}
            </button>

            {msg && (
              <p className="status" role="status" aria-live="polite">
                {msg}
              </p>
            )}

            <p>Need another link? Check spam first, then submit this form again to resend. Links expire after 30 minutes.</p>
            <small>
              By continuing, you agree to our <Link href="/terms">Terms of Service</Link> and{" "}
              <Link href="/privacy">Privacy Policy</Link>.
            </small>
            <p>
              Already registered? <Link href="/login">Sign in</Link>. Or{" "}
              <Link href="/">back to the homepage</Link>
              {" · "}
              <Link href="/contact">Contact</Link>.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
