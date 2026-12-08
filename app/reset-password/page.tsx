"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";

export default function ResetPassword() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);
  const [token, setToken] = useState("");
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get("token") || "";
    setToken(value);
    setChecked(true);
    if (value) window.history.replaceState(null, "", "/reset-password");
  }, []);

  const valid = /^[a-f0-9]{64}$/.test(token);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !valid) return;
    if (password !== confirm) {
      setMessage("Passwords must match.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await response.json();
      setMessage(data.error || data.message);
      if (response.ok) {
        setDone(true);
        setPassword("");
        setConfirm("");
        setToken("");
      }
    } catch {
      setMessage("Unable to reset your password. Please try again.");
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
        <div className="eyebrow">PASSWORD HELP</div>

        {done ? (
          <>
            <h1>Password updated.</h1>
            <p>You&apos;re ready to sign in and get back to reviewing this week&apos;s posts.</p>
            {message && (
              <p className="status" role="status" aria-live="polite">
                {message}
              </p>
            )}
            <Link className="button" href="/login">
              Sign in
            </Link>
            <p>
              <Link href="/contact">Contact</Link>
              {" · "}
              <Link href="/">Back to the homepage</Link>
            </p>
          </>
        ) : !checked ? (
          <p role="status">One moment…</p>
        ) : !valid ? (
          <>
            <h1>This reset link needs a refresh.</h1>
            <p>
              Open the complete link from your email, or request a new one. Reset links expire after 30 minutes and
              can be used once.
            </p>
            <Link className="button" href="/forgot-password">
              Request a new link
            </Link>
            <p>
              <Link href="/login">Back to sign in</Link>
              {" · "}
              <Link href="/contact">Contact support</Link>
            </p>
          </>
        ) : (
          <form onSubmit={submit}>
            <h1>Choose a new password.</h1>
            <p>Pick a new password for your account, then sign in when you&apos;re ready.</p>

            <label htmlFor="new-password">New password</label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              autoFocus
              required
              minLength={8}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <p className="field-hint">At least 8 characters.</p>

            <label htmlFor="confirm-password">Confirm password</label>
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />

            <button className="button" disabled={busy}>
              {busy ? "Saving…" : "Save new password"}
            </button>

            {message && (
              <p className="status" role="status" aria-live="polite">
                {message}
              </p>
            )}

            <p>
              <Link href="/login">Sign in</Link>
              {" · "}
              <Link href="/forgot-password">Request a new link</Link>
              {" · "}
              <Link href="/contact">Contact</Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
