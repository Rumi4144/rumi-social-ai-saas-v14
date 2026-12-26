"use client";

import { FormEvent, use, useEffect, useState } from "react";
import Link from "next/link";
import { signOut } from "next-auth/react";

type Preview =
  | { status: "loading" }
  | { status: "invalid" }
  | { status: "expired"; organizationName?: string }
  | { status: "accepted"; organizationName?: string }
  | { status: "valid"; organizationName: string; email: string };

type SessionUser = { email?: string | null } | null;

export default function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);

  const [preview, setPreview] = useState<Preview>({ status: "loading" });
  const [sessionUser, setSessionUser] = useState<SessionUser | undefined>(undefined);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [acceptedEmail, setAcceptedEmail] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/invitations/preview?token=${encodeURIComponent(token)}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data?.status) {
          setPreview({ status: "invalid" });
          return;
        }
        setPreview(data as Preview);
      })
      .catch((error) => {
        if (error.name !== "AbortError") setPreview({ status: "invalid" });
      });
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/auth/session", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        setSessionUser(data?.user ?? null);
      })
      .catch((error) => {
        if (error.name !== "AbortError") setSessionUser(null);
      });
    return () => controller.abort();
  }, []);

  async function accept(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage("");

    try {
      const res = await fetch("/api/invitations/accept", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          token,
          name,
          password,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setMessage(
          typeof data?.error === "string"
            ? data.error
            : "This invite link isn't valid anymore. Ask your teammate for a new one.",
        );
        return;
      }

      const email =
        typeof data?.email === "string" && data.email.includes("@")
          ? data.email.trim().toLowerCase()
          : preview.status === "valid"
            ? preview.email
            : "";
      setAcceptedEmail(email);
      setPassword("");
    } catch {
      setMessage("This invite link isn't valid anymore. Ask your teammate for a new one.");
    } finally {
      setSaving(false);
    }
  }

  const signedInEmail = sessionUser?.email?.trim().toLowerCase() || "";
  const showSignedInGate =
    preview.status === "valid" && sessionUser !== undefined && Boolean(signedInEmail) && !acceptedEmail;

  return (
    <div className="loginwrap">
      <div className="loginbox">
        <Link href="/" className="login-brand">
          <img src="/icons/icon-32.png" alt="" width={36} height={36} />
          Rumi Social AI
        </Link>
        <div className="eyebrow">YOUR INVITE</div>

        {preview.status === "loading" && (
          <>
            <h1>Checking your invite…</h1>
            <p role="status">One moment while we confirm this link.</p>
          </>
        )}

        {preview.status === "invalid" && (
          <>
            <h1>This invite link isn&apos;t valid anymore.</h1>
            <p>Ask your teammate for a fresh invite, or sign in if you already joined.</p>
            <p>
              <Link className="button" href="/login">
                Sign in
              </Link>
            </p>
            <p>
              <Link href="/contact">Contact support</Link>
              {" · "}
              <Link href="/">Back to the homepage</Link>
            </p>
          </>
        )}

        {preview.status === "expired" && (
          <>
            <h1>This invite has expired.</h1>
            <p>
              {preview.organizationName
                ? `Ask someone on ${preview.organizationName} to send a new invite.`
                : "Ask your teammate to send a new invite."}
            </p>
            <p>
              <Link className="button" href="/login">
                Sign in
              </Link>
            </p>
            <p>
              <Link href="/contact">Contact support</Link>
              {" · "}
              <Link href="/">Back to the homepage</Link>
            </p>
          </>
        )}

        {preview.status === "accepted" && !acceptedEmail && (
          <>
            <h1>This invite was already used.</h1>
            <p>
              {preview.organizationName
                ? `Sign in to continue with ${preview.organizationName}.`
                : "Sign in to continue with your team."}
            </p>
            <p>
              <Link className="button" href="/login">
                Sign in
              </Link>
            </p>
            <p>
              <Link href="/contact">Need a new invite? Contact support</Link>
              {" · "}
              <Link href="/">Back to the homepage</Link>
            </p>
          </>
        )}

        {acceptedEmail && (
          <>
            <h1>You&apos;re in. Sign in to continue.</h1>
            <p>
              Your invite for {acceptedEmail} is ready. Sign in with that email to start reviewing posts with your
              team.
            </p>
            <ol className="signup-next">
              <li>Sign in with your invite email</li>
              <li>Open This Week with your team</li>
              <li>Review posts, Library, and Scheduled together</li>
            </ol>
            <Link className="button" href={`/login?email=${encodeURIComponent(acceptedEmail)}`}>
              Continue to sign in
            </Link>
            <p>
              <Link href="/contact">Contact</Link>
              {" · "}
              <Link href="/">Back to the homepage</Link>
            </p>
          </>
        )}

        {showSignedInGate && preview.status === "valid" && (
          <>
            <h1>Join {preview.organizationName} on Rumi.</h1>
            <p>
              You&apos;re signed in as <b>{signedInEmail}</b>. This invite is for <b>{preview.email}</b>.
            </p>
            {signedInEmail === preview.email ? (
              <>
                <p>Continue to your workspace, or sign out if you need to accept this invite again later.</p>
                <Link className="button" href="/post-login">
                  Continue to your workspace
                </Link>
              </>
            ) : (
              <>
                <p>Sign out first, then accept this invite with the invited email.</p>
                <button
                  type="button"
                  className="button"
                  onClick={() => signOut({ callbackUrl: `/invite/${token}` })}
                >
                  Sign out to accept invite
                </button>
              </>
            )}
            <p>
              <Link href="/">Back to the homepage</Link>
            </p>
          </>
        )}

        {preview.status === "valid" && !acceptedEmail && sessionUser === undefined && (
          <p role="status">One moment…</p>
        )}

        {preview.status === "valid" && !acceptedEmail && !showSignedInGate && sessionUser !== undefined && (
          <form onSubmit={accept}>
            <h1>Join {preview.organizationName} on Rumi.</h1>
            <p>
              Accepting for <b>{preview.email}</b>. Create your password to join the team and start reviewing posts.
            </p>

            <label htmlFor="invite-name">Your name</label>
            <input
              id="invite-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              required
              minLength={2}
              autoFocus
            />

            <label htmlFor="invite-password">Create password</label>
            <input
              id="invite-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              required
              minLength={8}
            />
            <p className="field-hint">At least 8 characters.</p>

            <button type="submit" className="button" disabled={saving}>
              {saving ? "Accepting…" : "Accept invite"}
            </button>

            {message && (
              <p className="status" role="status" aria-live="polite">
                {message}
              </p>
            )}

            <p>
              Already have an account?{" "}
              <Link href={`/login?email=${encodeURIComponent(preview.email)}`}>Sign in</Link>. Or{" "}
              <Link href="/">back to the homepage</Link>.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
