"use client";

import { FormEvent, use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Preview =
  | { status: "loading" }
  | { status: "invalid" }
  | { status: "expired"; organizationName?: string }
  | { status: "accepted"; organizationName?: string }
  | { status: "valid"; organizationName: string };

export default function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const router = useRouter();

  const [preview, setPreview] = useState<Preview>({ status: "loading" });
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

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

      setMessage("You're in. Taking you to sign in…");

      setTimeout(() => {
        router.push("/login");
      }, 800);
    } catch {
      setMessage("This invite link isn't valid anymore. Ask your teammate for a new one.");
    } finally {
      setSaving(false);
    }
  }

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
              <Link href="/">Back to the homepage</Link>
            </p>
          </>
        )}

        {preview.status === "accepted" && (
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
              <Link href="/">Back to the homepage</Link>
            </p>
          </>
        )}

        {preview.status === "valid" && (
          <form onSubmit={accept}>
            <h1>Join {preview.organizationName} on Rumi.</h1>
            <p>
              Create your password to accept the invite and start reviewing posts with your team.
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

            <button type="submit" className="button" disabled={saving}>
              {saving ? "Accepting…" : "Accept invite"}
            </button>

            {message && (
              <p className="status" role="status" aria-live="polite">
                {message}
              </p>
            )}

            <p>
              Already have an account? <Link href="/login">Sign in</Link>. Or{" "}
              <Link href="/">back to the homepage</Link>.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
