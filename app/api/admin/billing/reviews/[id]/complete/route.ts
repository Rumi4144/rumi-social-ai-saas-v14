import { NextResponse } from "next/server";
import { superAdminContext } from "@/lib/admin/context";
import { prisma } from "@/lib/prisma";
import { apiError } from "@/lib/http/errors";
import { BILLING_REVIEW_TYPE } from "@/lib/billing/review";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await superAdminContext();
    if (request.headers.get("origin") !== new URL(request.url).origin) return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 });
    const { id } = await params, form = await request.formData();
    const organizationId = String(form.get("organizationId") || ""), note = String(form.get("note") || "").trim();
    if (!organizationId || organizationId.length > 200 || form.get("reviewedInStripe") !== "yes" || !note || note.length > 2000) return NextResponse.json({ error: "Review the billing issue and record a resolution note first." }, { status: 400 });
    const status = await prisma.$transaction(async tx => {
      const job = await tx.job.findFirst({ where: { id, organizationId, type: BILLING_REVIEW_TYPE } });
      if (!job) return 404;
      if (job.status === "succeeded") return 200;
      const saved = await tx.job.updateMany({ where: { id, organizationId, type: BILLING_REVIEW_TYPE, status: "pending" }, data: { status: "succeeded", progress: 100, result: { reviewedBy: admin.id, reviewedAt: new Date().toISOString(), note } } });
      if (!saved.count) return 409;
      await tx.auditLog.create({ data: { organizationId, userId: admin.id, action: "billing.review_completed", resource: "Job", resourceId: id, metadata: { note } } });
      return 200;
    });
    if (status !== 200) return NextResponse.json({ error: status === 404 ? "Billing notice not found in this organization." : "Refresh this notice before recording the review." }, { status });
    return NextResponse.redirect(new URL(`/admin/billing?organizationId=${encodeURIComponent(organizationId)}&saved=1`, request.url), 303);
  } catch (error) { return apiError(error, "Could not record billing review."); }
}
