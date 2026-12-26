import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { weeklyJobTypes } from "@/lib/weekly/preparation";

const globalConcurrency = 8;
const workspaceConcurrency = 2;
const retryDelayMs = 60_000;
export const weeklyStaleJobMs = 600_000;

type Candidate = { id: string; organizationId: string };

const weeklyJobPredicate = Prisma.sql`
  "type" IN (${Prisma.join(weeklyJobTypes)})
  AND jsonb_typeof("payload"->'weeklyPackId') = 'string'
`;

async function queuedWeeklyJobs(now: number): Promise<Candidate[]> {
  return prisma.$queryRaw<Candidate[]>`
    WITH recent_work AS (
      SELECT "organizationId",
        (COUNT(*) FILTER (WHERE "status" = 'running'))::integer AS running,
        MAX("updatedAt") AS last_served_at
      FROM "Job"
      WHERE ${weeklyJobPredicate} AND "status" IN ('running', 'succeeded')
        AND "updatedAt" >= ${new Date(now - weeklyStaleJobMs)}
      GROUP BY "organizationId"
    ), ranked_jobs AS (
      SELECT job."id", job."organizationId", job."updatedAt", recent_work.last_served_at,
        COALESCE(recent_work.running, 0) + ROW_NUMBER() OVER (
          PARTITION BY job."organizationId" ORDER BY job."updatedAt", job."id"
        ) AS workspace_position
      FROM "Job" AS job
      LEFT JOIN recent_work ON recent_work."organizationId" = job."organizationId"
      WHERE ${weeklyJobPredicate} AND job."status" = 'queued'
        AND (
          job."attempts" = 0 OR job."error" IS NULL
          OR job."updatedAt" < ${new Date(now - retryDelayMs)}
        )
    )
    SELECT "id", "organizationId"
    FROM ranked_jobs
    WHERE workspace_position <= ${workspaceConcurrency}
    ORDER BY workspace_position, last_served_at NULLS FIRST, "updatedAt", "id"
    LIMIT GREATEST(0, ${globalConcurrency}::bigint - (SELECT COALESCE(SUM(running), 0) FROM recent_work))
  `;
}

export async function claimWeeklyJob(organizationId: string, jobId: string): Promise<boolean> {
  return prisma.$transaction(async tx => {
    // Serialize capacity checks across scheduled workers and request kickoffs.
    // Commit the claim before any AI request or rendering starts.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(725351, 1)`;
    const now = Date.now();
    const [active] = await tx.$queryRaw<{ total: number; workspace: number }[]>`
      SELECT COUNT(*)::integer AS total,
        (COUNT(*) FILTER (WHERE "organizationId" = ${organizationId}))::integer AS workspace
      FROM "Job"
      WHERE ${weeklyJobPredicate} AND "status" = 'running'
        AND "updatedAt" >= ${new Date(now - weeklyStaleJobMs)}
    `;
    if (active.total >= globalConcurrency || active.workspace >= workspaceConcurrency) return false;

    const claimed = await tx.job.updateMany({
      where: {
        id: jobId, organizationId, status: "queued",
        type: { in: weeklyJobTypes },
        payload: { path: ["weeklyPackId"], string_starts_with: "" },
        OR: [{ attempts: 0 }, { error: null }, { updatedAt: { lt: new Date(now - retryDelayMs) } }],
      },
      data: { status: "running", progress: 10, attempts: { increment: 1 } },
    });
    return claimed.count === 1;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}

export async function dispatchWeeklyJobs(
  requestUrl: string,
  workerSecret: string,
  runJob: (request: Request) => Promise<Response>,
  { maxBatches = 4, deadlineMs = Date.now() + 15_000 }: { maxBatches?: number; deadlineMs?: number } = {},
) {
  const summary = { attempted: 0, completed: 0, retrying: 0, idle: 0, errors: 0 };
  for (let batch = 0; batch < maxBatches && (batch === 0 || Date.now() < deadlineMs); batch++) {
    const jobs = await queuedWeeklyJobs(Date.now());
    if (!jobs.length) break;

    const results = await Promise.allSettled(jobs.map(async ({ id, organizationId }) => {
      const response = await runJob(new Request(requestUrl, {
        method: "POST",
        headers: { "content-type": "application/json", "x-worker-secret": workerSecret },
        body: JSON.stringify({ jobId: id, organizationId, exact: true }),
      }));
      if (!response.ok) return "error";
      const { status } = await response.json();
      return status as string;
    }));
    summary.attempted += jobs.length;
    let idle = 0;
    for (const result of results) {
      if (result.status === "rejected") summary.errors++;
      else if (result.value === "succeeded") summary.completed++;
      else if (result.value === "queued") summary.retrying++;
      else if (result.value === "idle") idle++;
      else summary.errors++;
    }
    summary.idle += idle;
    // Another invocation claimed the batch or occupied the available slots.
    if (idle === jobs.length) break;
  }
  return summary;
}
