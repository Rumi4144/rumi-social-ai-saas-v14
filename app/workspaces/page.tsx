import Link from "next/link";
import { studioPageContext } from "@/lib/studio/page-context";
import StudioRecovery from "@/components/StudioRecovery";
import OpenWorkspace from "@/components/OpenWorkspace";
import styles from "@/components/account.module.css";

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Editor",
  editor: "Editor",
  viewer: "Viewer",
};

function roleLabel(role: string) {
  return ROLE_LABELS[role] || role;
}

export default async function Workspaces() {
  const { context: ctx, recovery } = await studioPageContext();
  if (recovery) return <StudioRecovery recovery={recovery} />;
  const solo = ctx.memberships.length <= 1;
  return (
    <>
      <div className="eyebrow">YOUR BUSINESSES</div>
      <h1>Switch business workspace</h1>
      <p>
        {solo
          ? `Only one business on this account right now: ${ctx.organization.name}.`
          : `You’re in ${ctx.organization.name}. Open another business below when you need to switch.`}
      </p>
      <div className="workspacegrid">
        {ctx.memberships.map((m) => {
          const current = m.organizationId === ctx.organizationId;
          return (
            <article
              className={`card ${styles.workspaceCard}`}
              data-current={current ? "true" : "false"}
              key={m.id}
            >
              <span className={styles.badge} data-state={current ? "current" : "muted"}>
                {current ? "Currently open" : roleLabel(m.role)}
              </span>
              <h2>{m.organization.name}</h2>
              {!current && <p>{roleLabel(m.role)}</p>}
              {current ? (
                <p>
                  <Link href="/dashboard">Continue to This Week →</Link>
                </p>
              ) : (
                <OpenWorkspace organizationId={m.organizationId} label="Open this business" />
              )}
            </article>
          );
        })}
      </div>
      {solo && (
        <section className={styles.empty}>
          <h2>Need another business?</h2>
          <p>
            Finish setup from onboarding, or contact support when you’re ready to add another workspace on this account.
          </p>
          <p className={styles.emptyActions}>
            <Link href="/onboarding">Continue onboarding</Link>
            <Link href="/contact">Contact support</Link>
          </p>
        </section>
      )}
      <p>
        <Link href="/dashboard">← This Week</Link>
        {" · "}
        <Link href="/team">Team</Link>
        {" · "}
        <Link href="/settings">Settings</Link>
        {" · "}
        <Link href="/library">Library</Link>
        {" · "}
        <Link href="/contact">Contact</Link>
      </p>
    </>
  );
}
