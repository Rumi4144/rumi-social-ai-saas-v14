import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { superAdminContext } from "@/lib/admin/context";
import AdminOrganizationGrid from "@/components/AdminOrganizationGrid";
import AdminCreateOrganization from "@/components/AdminCreateOrganization";
import AdminTabs from "@/components/AdminTabs";

export default async function AdminPage() {
  try {
    await superAdminContext();
  } catch (error: any) {
    if (error?.message === "UNAUTHENTICATED") {
      redirect("/login");
    }
    redirect("/dashboard");
  }

  const organizations = await prisma.organization.findMany({
    orderBy: {
      name: "asc",
    },
    include: {
      memberships: {
        include: {
          user: {
            select: {
              id: true,
              email: true,
              name: true,
            },
          },
        },
      },
      brands: {
        include: {
          _count: {
            select: {
              campaigns: true,
            },
          },
        },
      },
      subscription: true,
    },
  });

  const pendingRequests = await prisma.job.count({ where: { type: "CONTENT_CHANGE_REQUEST", status: "pending" } });
  const pendingBilling = await prisma.job.count({ where: { type: "BILLING_REVIEW", status: "pending" } });

  const totals = organizations.reduce(
    (acc, org) => {
      acc.users += org.memberships.length;
      acc.brands += org.brands.length;
      acc.campaigns += org.brands.reduce(
        (sum, brand) => sum + brand._count.campaigns,
        0,
      );
      acc.credits += org.subscription?.credits ?? 0;
      return acc;
    },
    {
      users: 0,
      brands: 0,
      campaigns: 0,
      credits: 0,
    },
  );

  return (
    <>
      <AdminTabs active="overview" />
      <section className="hero v2">
        <div>
          <div className="eyebrow">MASTER ADMIN · RUMI SOCIAL AI</div>

          <h1>Control Center</h1>

          <p>
            Manage organizations, users, brands, campaigns, plans and usage
            across the platform.
          </p>
        </div>

        <div className="orb">
          ADMIN
          <small>SECURE</small>
        </div>
      </section>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
          gap: 14,
          marginTop: 28,
        }}
      >
        {[
          ["Organizations", organizations.length],
          ["Users", totals.users],
          ["Brands", totals.brands],
          ["Campaigns", totals.campaigns],
          ["AI Credits", totals.credits],
        ].map(([label, value]) => (
          <div className="card" key={label}>
            <div className="eyebrow">{label}</div>
            <div
              style={{
                fontSize: 36,
                fontWeight: 800,
                marginTop: 8,
              }}
            >
              {value}
            </div>
          </div>
        ))}
      </div>

      <section className="card" style={{ marginTop: 24 }}>
        <h2>User Activity</h2>
        <p>See recent sign-ins, last activity and estimated active time.</p>
        <Link className="button" href="/admin/activity">View User Activity</Link>
      </section>

      <section className="card" style={{ marginTop: 24, borderColor: pendingRequests ? "#cf9b3d" : undefined }}>
        <h2>Customer requests · {pendingRequests} pending</h2>
        <p>Photo, design and wording changes from all customers appear together here.</p>
        <Link className="button" href="/admin/requests">Review all requests →</Link>
      </section>

      <AdminCreateOrganization />

      <section className="card" style={{ marginTop: 24, borderColor: pendingBilling ? "#cf9b3d" : undefined }}>
        <h2>Billing review · {pendingBilling} pending</h2>
        <p>Review payment failures, refunds, disputes, fraud warnings and subscription price configuration.</p>
        <Link className="button" href="/admin/billing">Review billing notices →</Link>
      </section>

      <AdminOrganizationGrid organizations={organizations} />
    </>
  );
}
