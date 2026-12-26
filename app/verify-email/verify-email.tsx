"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

export default function VerifyEmail({ token }: { token: string }) {
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);
  const [message, setMessage] = useState("");
  const valid = /^[a-f0-9]{64}$/.test(token);

  useEffect(() => {
    if (token) window.history.replaceState(null, "", "/verify-email");
  }, [token]);

  async function confirm() {
    if (busy || verified || !valid) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw Error(typeof result.error === "string" ? result.error : "Could not verify your email.");
      }
      setVerified(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not verify your email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="loginwrap">
      <section className="loginbox">
        <Link href="/" className="login-brand">
          <img src="/icons/icon-32.png" alt="" width={36} height={36} />
          Rumi Social AI
        </Link>
        <div className="eyebrow">START FREE</div>
        <h1>{verified ? "You're verified. Welcome in." : "One click to unlock your free week."}</h1>

        {verified ? (
          <>
            <p>
              You&apos;re in—100 trial credits are ready. Sign in to prepare your first week of posts. Finished media will
              also appear in Library after you create it.
            </p>
            <ol className="signup-next">
              <li>Sign in with your verified email</li>
              <li>Finish a short business setup</li>
              <li>Prepare This Week and review before anything goes live</li>
            </ol>
            <Link className="button" href="/login">
              Sign in to continue
            </Link>
            <p>
              <Link href="/contact">Need help? Contact</Link>
            </p>
          </>
        ) : (
          <>
            <p>
              Confirm your email to finish signup and unlock your free trial. Links expire 30 minutes after they are sent.
            </p>
            <button className="button" type="button" disabled={busy || !valid} onClick={confirm}>
              {busy ? "Verifying…" : "Verify email"}
            </button>
            {!valid && (
              <p role="alert">
                Open the complete link from your verification email, or request a new one below.
              </p>
            )}
            {message && (
              <p className="status" role="alert">
                {message}
              </p>
            )}
            <p>
              <Link href="/signup">Request a new verification email</Link>
              {" · "}
              <Link href="/login">Sign in</Link>
              {" · "}
              <Link href="/contact">Contact</Link>
            </p>
          </>
        )}
      </section>
    </div>
  );
}
