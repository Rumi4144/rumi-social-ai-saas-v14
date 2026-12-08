"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";

function safeCallbackUrl(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/post-login";
  if (value.startsWith("/login") || value.startsWith("/signup")) return "/post-login";
  return value;
}

function safeEmailPrefill(value: string | null) {
  if (!value) return "";
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "";
  return email;
}

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [emailPrefill, setEmailPrefill] = useState(false);
  const [returnPath, setReturnPath] = useState("/post-login");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const prefill = safeEmailPrefill(params.get("email"));
    if (prefill) {
      setEmail(prefill);
      setEmailPrefill(true);
    }
    setReturnPath(safeCallbackUrl(params.get("callbackUrl")));
  }, []);

  async function go(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (signingIn) return;

    setSigningIn(true);
    setMsg("Signing in...");

    const next = safeCallbackUrl(new URLSearchParams(window.location.search).get("callbackUrl"));
    const destination = next === "/post-login" ? "/post-login" : `/post-login?next=${encodeURIComponent(next)}`;

    try {
      const result = await signIn("credentials", {
        email: email.trim().toLowerCase(),
        password,
        callbackUrl: destination,
        redirect: false,
      });
      if (!result || result.error || !result.ok) {
        setMsg(result?.error === "CredentialsSignin" ? "Incorrect email or password. Please try again." : "Unable to sign in. Please try again.");
        setSigningIn(false);
        return;
      }
      window.location.assign(destination);
    } catch {
      setMsg("Unable to sign in. Please try again.");
      setSigningIn(false);
    }
  }

  return (
    <div className="loginwrap">
      <form className="loginbox" onSubmit={go}>
        <Link href="/" className="login-brand">
          <img src="/icons/icon-32.png" alt="" width={36} height={36} />
          Rumi Social AI
        </Link>
        <div className="eyebrow">SIGN IN</div>

        <h1>Welcome back.</h1>
        <p>
          {returnPath !== "/post-login"
            ? "Sign in to continue where you left off."
            : "Sign in to review this week's posts and keep publishing with confidence."}
        </p>

        <label htmlFor="login-email">Email</label>
        <input
          id="login-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          autoFocus={!emailPrefill}
          required
        />

        <label htmlFor="login-password">Password</label>
        <input
          id="login-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          autoFocus={emailPrefill}
          required
          minLength={8}
        />

        <div
          style={{
            textAlign: "right",
            marginTop: "10px",
            marginBottom: "18px",
          }}
        >
          <Link href="/forgot-password">Forgot password?</Link>
        </div>

        <button type="submit" className="button" disabled={signingIn}>
          {signingIn ? "Signing in..." : "Sign in"}
        </button>

        {msg && <p className="status" role={signingIn ? "status" : "alert"}>{msg}</p>}

        <p>
          New here? <Link href="/signup">Start free with 100 credits</Link>. Or{" "}
          <Link href="/">back to the homepage</Link>
          {" · "}
          <Link href="/contact">Contact</Link>.
        </p>
      </form>
    </div>
  );
}
