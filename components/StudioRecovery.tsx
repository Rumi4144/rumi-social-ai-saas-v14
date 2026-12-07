import Link from "next/link";

export default function StudioRecovery({
  recovery,
}: {
  recovery: { title: string; description: string; href: string; action: string };
}) {
  return (
    <section className="card">
      <div className="eyebrow">RUMI SOCIAL AI</div>
      <h1>{recovery.title}</h1>
      <p>{recovery.description}</p>
      <p>
        <a className="button" href={recovery.href}>
          {recovery.action}
        </a>
      </p>
      <p>
        <Link href="/dashboard">This Week</Link>
        {" · "}
        <Link href="/settings">Settings</Link>
        {" · "}
        <Link href="/contact">Contact</Link>
      </p>
    </section>
  );
}
