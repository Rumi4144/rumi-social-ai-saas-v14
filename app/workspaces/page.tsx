import Link from "next/link";
import { studioPageContext } from "@/lib/studio/page-context";
import StudioRecovery from "@/components/StudioRecovery";
import OpenWorkspace from "@/components/OpenWorkspace";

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
      <div className="eyebrow">WORKSPACES</div>
      <h1>Switch business workspace.</h1>
      <p>
        {solo
          ? `Only one business on this account right now: ${ctx.organization.name}.`
          : `You’re in ${ctx.organization.name}. Open another business below when you need to switch.`}
      </p>
      <div className="workspacegrid">
        {ctx.memberships.map((m) => (
          <article className="card" key={m.id}>
            <span className="eyebrow">{roleLabel(m.role)}</span>
            <h2>{m.organization.name}</h2>
            {m.organizationId === ctx.organizationId ? (
              <p>Currently open</p>
            ) : (
              <OpenWorkspace organizationId={m.organizationId} label="Open this business" />
            )}
          </article>
        ))}
      </div>
      {solo && (
        <p>
          Need another business later? Finish setup from <Link href="/onboarding">onboarding</Link> or ask support from{" "}
          <Link href="/contact">Contact</Link>.
        </p>
      )}
      <p>
        <Link href="/dashboard">← This Week</Link>
        {" · "}
        <Link href="/team">Team</Link>
        {" · "}
        <Link href="/agency">Agency</Link>
        {" · "}
        <Link href="/contact">Contact</Link>
      </p>
    </>
  );
}
