import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { studioPageContext } from "@/lib/studio/page-context";
import StudioRecovery from "@/components/StudioRecovery";
import styles from "@/components/account.module.css";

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
      <div className="eyebrow">TEAM &amp; ACCESS</div>
      <h1>Workspace members</h1>
      <p>
        {solo
          ? `You’re the only member of ${ctx.organization.name} for now. Invites help a teammate review This Week with you.`
          : `Members and roles for ${ctx.organization.name}. Ask your workspace owner to change access.`}
      </p>

      {members.length ? (
        <section className={styles.memberGrid} aria-label="Workspace members">
          {members.map((member) => (
            <article className={styles.member} key={member.id}>
              <div>
                <strong>{member.user.name || "Workspace member"}</strong>
                <span>{roleLabel(member.role)}</span>
              </div>
              <span className={styles.badge} data-state={member.role === "owner" ? "current" : "muted"}>
                {roleLabel(member.role)}
              </span>
            </article>
          ))}
        </section>
      ) : (
        <section className={styles.empty}>
          <h2>No members yet</h2>
          <p>No members are assigned to this workspace yet. Contact support if you expected to see teammates here.</p>
          <p className={styles.emptyActions}>
            <Link href="/contact">Contact support</Link>
            <Link href="/settings">Settings</Link>
          </p>
        </section>
      )}

      {solo && members.length > 0 && (
        <section className={styles.empty}>
          <h2>Invite a teammate</h2>
          <p>
            When you’re ready for help reviewing or posting, contact support to send an invite. Viewers can browse This
            Week without approving or posting.
          </p>
          <p className={styles.emptyActions}>
            <Link href="/contact">Contact support</Link>
            <Link href="/dashboard">Review This Week →</Link>
          </p>
        </section>
      )}

      <p>
        <Link href="/dashboard">← This Week</Link>
        {" · "}
        <Link href="/settings">Settings</Link>
        {" · "}
        <Link href="/workspaces">Switch business</Link>
        {" · "}
        <Link href="/library">Library</Link>
        {" · "}
        <Link href="/contact">Contact</Link>
      </p>
    </>
  );
}
