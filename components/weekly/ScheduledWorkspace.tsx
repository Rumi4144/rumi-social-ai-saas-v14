"use client";
import { useRouter } from "next/navigation";
import type { WeeklyItem } from "@/lib/weekly/types";
import WeeklyCard from "./WeeklyCard";
import styles from "./weekly.module.css";

export default function ScheduledWorkspace({ items, canManage }: { items: WeeklyItem[]; canManage: boolean }) {
  const router = useRouter();
  const needsHelp = items.filter(item => item.needsAttention).length;
  return (
    <div className={styles.workspace}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>Your delivery queue</span>
          <h1>Scheduled & delivery</h1>
          <p>
            Upcoming posts and any destination that needs a closer look. Successfully posted items leave this queue once
            every destination is complete.
          </p>
        </div>
        <a href="/dashboard">← This Week</a>
      </header>
      <div className={styles.toolbar}>
        <button onClick={() => router.refresh()}>Refresh status</button>
        <nav className={styles.toolbarLinks} aria-label="Delivery shortcuts">
          <a href="/library">Library →</a>
          <a href="/settings">Manage connected accounts</a>
          <a href="/extras">Create extra →</a>
        </nav>
      </div>
      {needsHelp > 0 && (
        <p className={styles.notice} role="status">
          {needsHelp === 1 ? "1 post needs help posting." : `${needsHelp} posts need help posting.`} Open Details on the
          card, review the delivery status, then retry or check the destination account in{" "}
          <a href="/settings">Settings</a>. Need a hand? <a href="/contact">Contact support</a>.
        </p>
      )}
      {items.length ? (
        <div className={styles.grid}>
          {items.map(item => (
            <WeeklyCard key={item.id} item={item} canManage={canManage} onChanged={() => router.refresh()} />
          ))}
        </div>
      ) : (
        <section className={styles.empty}>
          <h2>Nothing in the delivery queue</h2>
          <p>
            Approve a This Week post, connect an account in Settings, then choose Post or schedule. You can still download
            approved posts anytime from Library.
          </p>
          <p className={styles.emptyActions}>
            <a href="/dashboard">Review this week →</a>
            <a href="/library">Open Library</a>
            <a href="/settings">Manage connected accounts</a>
            <a href="/extras">Create extra</a>
            <a href="/billing">Plan &amp; credits</a>
            <a href="/contact">Contact</a>
          </p>
        </section>
      )}
      <footer className={styles.plan}>
        <a href="/dashboard">← This Week</a>
        {" · "}
        <a href="/library">Library</a>
        {" · "}
        <a href="/extras">Create extra</a>
        {" · "}
        <a href="/settings">Settings</a>
        {" · "}
        <a href="/contact">Contact</a>
      </footer>
    </div>
  );
}
