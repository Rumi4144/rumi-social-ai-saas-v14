import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { studioPageContext } from "@/lib/studio/page-context";
import StudioRecovery from "@/components/StudioRecovery";

export const dynamic = "force-dynamic";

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

export default async function Team() {
  const { context: ctx, recovery } = await studioPageContext();
  if (!ctx) return <StudioRecovery recovery={recovery!} />;
  const members = await prisma.membership.findMany({
    where: { organizationId: ctx.organizationId },
    select: { id: true, role: true, user: { select: { name: true } } },
  });
  const solo = members.length <= 1;
  return (
    <>
      <div className="eyebrow">TEAM & ACCESS</div>
      <h1>Workspace members.</h1>
      <p>
        {solo
          ? `You’re the only member of ${ctx.organization.name} for now. Need a teammate later? `
          : `Members and roles for ${ctx.organization.name}. Ask your workspace owner to change access. `}
        {solo ? (
          <>
            <Link href="/contact">Contact support</Link> to send an invite.
          </>
        ) : (
          <>
            Review posts together from <Link href="/dashboard">This Week</Link>.
          </>
        )}
      </p>
      <section className="queue">
        {members.map((member) => (
          <div className="qrow" key={member.id}>
            <span>{member.user.name || "Workspace member"}</span>
            <span>{roleLabel(member.role)}</span>
          </div>
        ))}
      </section>
      {!members.length && <p>No members are assigned to this workspace yet.</p>}
      <p>
        <Link href="/dashboard">← This Week</Link>
        {" · "}
        <Link href="/settings">Settings</Link>
        {" · "}
        <Link href="/workspaces">Switch business</Link>
        {" · "}
        <Link href="/contact">Contact</Link>
      </p>
    </>
  );
}
