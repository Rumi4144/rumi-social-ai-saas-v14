import { NextResponse } from "next/server";
import { POST as runJob } from "@/app/api/jobs/run/route";
import { prisma } from "@/lib/prisma";
import { weeklyImageAttemptLimit, weeklyJobTypes } from "@/lib/weekly/preparation";
import { dispatchWeeklyJobs, weeklyStaleJobMs } from "@/lib/weekly/queue";
import { providerImageJobId, weeklyPhotoUnavailable, weeklyRetryReason } from "@/lib/weekly/recovery";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(request: Request) {
  const { CRON_SECRET, WORKER_SECRET } = process.env;
  if (!CRON_SECRET || request.headers.get("authorization") !== `Bearer ${CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!WORKER_SECRET) return NextResponse.json({ error: "Worker unavailable" }, { status: 503 });

  const startedAt = Date.now();
  const weeklyJobs = {
    type: { in: weeklyJobTypes },
    payload: { path: ["weeklyPackId"], string_starts_with: "" },
  };
  // Give interrupted jobs ten minutes before examining saved work.
  // Never resubmit an uncertain paid request.
  const expired = await prisma.job.updateMany({
    where: { ...weeklyJobs, status: "running", updatedAt: { lt: new Date(startedAt - weeklyStaleJobMs) } },
    data: { status: "failed", progress: 100, error: "Preparation was interrupted. Review the saved provider request before retrying." },
  });
  // A terminated worker can leave a purchased image or completed copy response
  // saved but its parent step unfinished. Resume that durable result without
  // requiring the customer to keep a browser open or an admin to click retry.
  // Reuse the same policy as admin recovery, including the three-attempt limit.
  const interrupted = await prisma.job.findMany({
    where: { ...weeklyJobs, status: "failed", attempts: { lt: weeklyImageAttemptLimit }, OR: [{ error: null }, { error: { not: weeklyPhotoUnavailable } }] },
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    take: 20,
  });
  const providers = interrupted.length ? await prisma.job.findMany({
    where: {
      type: "IMAGE_PROVIDER_TASK",
      id: { in: interrupted.filter(job => job.type === "GENERATE_IMAGE").map(job => providerImageJobId(job.organizationId, job.id)) },
    },
  }) : [];
  let resumed = 0;
  for (const job of interrupted) {
    const provider = providers.find(row => row.id === providerImageJobId(job.organizationId, job.id));
    if (weeklyRetryReason(job, provider)) {
      // Rotate deferred rows through the bounded recovery scan. Otherwise twenty
      // ambiguous provider submissions could hide every recoverable later step.
      await prisma.job.updateMany({
        where: { id: job.id, organizationId: job.organizationId, status: "failed", updatedAt: job.updatedAt },
        data: { updatedAt: new Date() },
      });
      continue;
    }
    const claim = await prisma.job.updateMany({
      where: { id: job.id, organizationId: job.organizationId, status: "failed", attempts: job.attempts, updatedAt: job.updatedAt },
      data: { status: "queued", error: null, progress: 0 },
    });
    resumed += claim.count;
  }
  // Leave time for the final wave to finish before the invocation deadline.
  const dispatch = await dispatchWeeklyJobs(request.url, WORKER_SECRET, runJob, {
    deadlineMs: startedAt + 105_000,
  });
  if (Date.now() - startedAt < 245_000) {
    const repair = await import("@/lib/weekly/repair");
    await Promise.allSettled([repair.repairWeeklyDrafts(), repair.finishUploadedReels()])
      .then(results => results.forEach(r => { if (r.status === "rejected") console.error("Weekly recovery failed", r.reason?.name); }));
  }
  const summary = { ...dispatch, expired: expired.count, resumed };
  console.info("CRON_WEEKLY_RESULT", JSON.stringify(summary));
  return NextResponse.json(summary);
}
