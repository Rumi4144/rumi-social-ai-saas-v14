import Link from "next/link";
import { prisma } from "@/lib/prisma";

export default async function System() {
  let db = "Operational";
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    db = "Unavailable";
  }
  const services = [
    ["Database", db],
    ["Authentication", process.env.AUTH_SECRET ? "Configured" : "Missing"],
    ["OpenAI", process.env.OPENAI_API_KEY ? "Configured" : "Missing"],
    ["Stripe", process.env.STRIPE_SECRET_KEY ? "Configured" : "Missing"],
    ["Runway", process.env.RUNWAY_PRODUCTION_API_KEY || process.env.RUNWAY_API_KEY ? "Configured" : "Missing"],
    ["Token encryption", process.env.TOKEN_ENCRYPTION_KEY ? "Configured" : "Missing"],
    ["Background worker", process.env.WORKER_SECRET ? "Configured" : "Missing"],
  ];
  return (
    <>
      <div className="eyebrow">SYSTEM READINESS · V14</div>
      <h1>Service readiness.</h1>
      <p>Server-side configuration status for this deployment. Secrets are never displayed.</p>
      <div className="systemgrid">
        {services.map(([name, status]) => (
          <div className="card" key={name}>
            <span className="eyebrow">{name}</span>
            <h3 className={status === "Operational" || status === "Configured" ? "ok" : "warn"}>{status}</h3>
          </div>
        ))}
      </div>
      <div className="launchbox">
        <h2>Before you deploy</h2>
        <p>
          Run <code>npm run production:check</code> before deployment. Then complete database migrations and provider
          integration tests.
        </p>
      </div>
      {!services.every(([, status]) => status === "Operational" || status === "Configured") && (
        <p role="status">
          Some services still need configuration. Customer This Week, Library, and downloads stay available where
          already set up. <Link href="/contact">Contact support</Link> if you need help finishing setup.
        </p>
      )}
      <p>
        <Link href="/dashboard">← This Week</Link>
        {" · "}
        <Link href="/library">Library</Link>
        {" · "}
        <Link href="/admin">Master Admin</Link>
        {" · "}
        <Link href="/contact">Contact</Link>
      </p>
    </>
  );
}
