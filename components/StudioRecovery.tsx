import Link from "next/link";
import styles from "./account.module.css";

export default function StudioRecovery({
  recovery,
}: {
  recovery: { title: string; description: string; href: string; action: string };
}) {
  return (
    <section className={styles.recovery} aria-labelledby="studio-recovery-title">
      <div className="eyebrow">NEED A QUICK PATH BACK</div>
      <h1 id="studio-recovery-title">{recovery.title}</h1>
      <p>{recovery.description}</p>
      <div className={styles.actions}>
        <a className="button" href={recovery.href}>
          {recovery.action}
        </a>
      </div>
      <p className={styles.links}>
        <Link href="/dashboard">This Week</Link>
        {" · "}
        <Link href="/library">Library</Link>
        {" · "}
        <Link href="/settings">Settings</Link>
        {" · "}
        <Link href="/contact">Contact</Link>
      </p>
    </section>
  );
}
