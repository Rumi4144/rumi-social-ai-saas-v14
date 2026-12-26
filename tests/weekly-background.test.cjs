const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./helpers/weekly-load.cjs");
const prismaRuntime = { Prisma: { sql: (strings) => strings, join: (entries) => entries } };

test("preparing a weekly campaign queues server work after returning the saved pack", async (t) => {
  const priorSecret = process.env.WORKER_SECRET;
  t.after(() => {
    if (priorSecret === undefined) delete process.env.WORKER_SECRET;
    else process.env.WORKER_SECRET = priorSecret;
  });
  process.env.WORKER_SECRET = "test-worker";
  const dispatches = [];
  const callbacks = [];
  const prepared = { pack: { id: "pack-a", campaignId: "campaign-a" } };
  let reused = false;
  const worker = async () => Response.json({ status: "succeeded" });
  const { POST } = load("app/api/weekly/route.ts", {
    "next/server": { NextResponse: Response, after: (callback) => callbacks.push(callback) },
    "@/lib/auth/context": { tenantContext: async () => ({ organizationId: "org-a", role: "owner" }) },
    "@/lib/weekly/service": {
      prepareWeekly: async (context, data) => {
        assert.equal(context.organizationId, "org-a");
        assert.equal(data.action, "prepare");
        return reused ? { ...prepared, reused: true } : prepared;
      },
    },
    "@/lib/http/errors": { apiError: (error) => { throw error; } },
    "@/app/api/jobs/run/route": { POST: worker },
    "@/lib/weekly/queue": {
      dispatchWeeklyJobs: async (...args) => {
        dispatches.push(args);
        return { attempted: 1, errors: 0 };
      },
    },
  });
  const url = "https://test.example/api/weekly";
  const send = (payload) => POST(new Request(url, { method: "POST", body: JSON.stringify(payload) }));
  assert.equal((await send({ action: "prepare" })).status, 400);
  assert.equal(callbacks.length, 0);
  const payload = { action: "prepare", requestId: "09b68d44-650c-4da4-bd51-62bc04d9f919", expectedCredits: 7 };
  const response = await send(payload);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), prepared);
  assert.equal(dispatches.length, 0);
  assert.equal(callbacks.length, 1);
  await callbacks[0]();
  assert.equal(dispatches.length, 1);
  assert.deepEqual(dispatches[0].slice(0, 3), [url, "test-worker", worker]);
  reused = true;
  assert.equal((await (await send(payload)).json()).reused, true);
  assert.equal(callbacks.length, 1, "An idempotent replay leaves work on the existing queue");
});

test("twenty weekly campaigns receive drafts within bounded simulated cron rounds", async () => {
  const jobs = Array.from({ length: 20 }, (_, index) => ({
    id: `plan-${index}`, organizationId: `org-${index}`, type: "CREATE_EVERYTHING", status: "queued", attempts: 0, age: index,
  }));
  const processing = new Map();
  const lastWorked = new Map();
  const firstDraft = new Map();
  const fullCampaign = new Map();
  const attempts = new Map();
  let peak = 0;
  let nextAge = jobs.length;
  let cronRound = 0;

  process.env.CRON_SECRET = "test-cron";
  process.env.WORKER_SECRET = "test-worker";

  // Model the ranked Postgres query and a stubbed image provider. These rounds
  // bound scheduler work; they do not measure production provider latency.
  const prisma = {
    job: { updateMany: async () => ({ count: 0 }), findMany: async () => [] },
    $queryRaw: async (strings) => {
      assert.match(strings.join("?"), /ORDER BY workspace_position, last_served_at NULLS FIRST/i);
      const ranked = [];
      const ranks = new Map();
      for (const job of jobs.filter(job => job.status === "queued" && (!job.retryAfter || job.retryAfter <= cronRound)).sort((a, b) => a.age - b.age)) {
        const rank = (ranks.get(job.organizationId) || 0) + 1;
        ranks.set(job.organizationId, rank);
        if (rank <= 2) ranked.push({ job, rank });
      }
      const batch = ranked.sort((a, b) => a.rank - b.rank
        || (lastWorked.get(a.job.organizationId) || 0) - (lastWorked.get(b.job.organizationId) || 0)
        || a.job.age - b.job.age
      ).slice(0, 8).map(entry => entry.job);
      if (ranked.filter(entry => entry.rank === 1).length >= 8) {
        assert.equal(new Set(batch.map(job => job.organizationId)).size, 8);
      }
      return batch;
    },
  };

  const { GET } = load("app/api/cron/weekly/route.ts", {
    "next/server": { NextResponse: Response },
    "@prisma/client": prismaRuntime,
    "@/lib/prisma": { prisma },
    "@/app/api/jobs/run/route": { POST: async request => {
      assert.equal(request.headers.get("x-worker-secret"), "test-worker");
      const { jobId, organizationId, exact } = await request.json();
      assert.equal(exact, true);
      const job = jobs.find(row => row.id === jobId);
      assert.equal(job.organizationId, organizationId);
      assert.equal(job.status, "queued");
      job.status = "running";
      lastWorked.set(organizationId, nextAge++);
      attempts.set(jobId, (attempts.get(jobId) || 0) + 1);
      processing.set(organizationId, (processing.get(organizationId) || 0) + 1);
      assert.ok(processing.get(organizationId) <= 2);
      const running = [...processing.values()].reduce((total, value) => total + value, 0);
      assert.ok(running <= 8);
      peak = Math.max(peak, running);
      await new Promise(resolve => setImmediate(resolve));

      if (job.type === "CREATE_EVERYTHING") {
        job.status = "succeeded";
        for (let day = 0; day < 7; day++) {
          jobs.push({ id: `${job.id}-image-${day}`, organizationId, type: "GENERATE_IMAGE", status: "queued", attempts: 0, age: nextAge++ });
        }
      } else if (job.id === "plan-3-image-0" && attempts.get(jobId) === 1) {
        job.status = "queued";
        job.retryAfter = cronRound + 1;
      } else {
        job.status = "succeeded";
        if (!firstDraft.has(organizationId)) firstDraft.set(organizationId, cronRound);
        if (jobs.filter(row => row.organizationId === organizationId && row.type === "GENERATE_IMAGE" && row.status === "succeeded").length === 7) {
          fullCampaign.set(organizationId, cronRound);
        }
      }
      processing.set(organizationId, processing.get(organizationId) - 1);
      return Response.json({ status: job.status });
    } },
  });

  const url = "https://test.example/api/cron/weekly";
  assert.equal((await GET(new Request(url))).status, 401);
  while (jobs.some(job => job.status === "queued")) {
    assert.ok(++cronRound <= 6, "Twenty campaigns should drain within six simulated cron rounds");
    const response = await GET(new Request(url, { headers: { authorization: "Bearer test-cron" } }));
    const result = await response.json();
    assert.ok(result.attempted > 0 && result.attempted <= 32);
    assert.equal(result.errors, 0);
  }
  assert.equal(firstDraft.size, 20);
  const slowestFirstDraft = Math.max(...firstDraft.values());
  assert.ok(slowestFirstDraft <= 2, `The slowest first draft took ${slowestFirstDraft} simulated cron rounds`);
  assert.equal(fullCampaign.size, 20);
  assert.equal(jobs.length, 160);
  assert.ok(jobs.every(job => job.status === "succeeded"));
  assert.equal(peak, 8);
  assert.equal(attempts.get("plan-3-image-0"), 2);
  assert.equal([...attempts.values()].reduce((total, count) => total + count, 0), 161);
});

test("interrupted weekly steps resume only durable tenant-owned results within the retry budget", async () => {
  const { providerImageJobId } = load("lib/weekly/recovery.ts");
  const old = new Date(Date.now() - 900_000);
  const step = (id, extra = {}) => ({ id, organizationId: "org-a", type: "GENERATE_IMAGE", status: "running", attempts: 1,
    payload: { weeklyPackId: "pack-a" }, result: null, updatedAt: old, ...extra });
  const jobs = [step("saved-image"), step("unknown-image"), step("foreign-image"), step("rejected-image"),
    step("exhausted", { attempts: 3 }), step("website", { payload: { weeklyPackId: "pack-a", sourceImageUrl: "https://brand.test/a.jpg" } }),
    step("copy", { type: "CREATE_EVERYTHING", result: { generatedPack: { title: "Saved copy" } } }),
    step("unknown-copy", { type: "CREATE_EVERYTHING" }), step("not-weekly", { payload: {} })];
  const provider = (id, extra = {}) => ({ id: providerImageJobId("org-a", id), organizationId: "org-a", type: "IMAGE_PROVIDER_TASK", status: "succeeded", result: { base64: "purchased-bytes" }, ...extra });
  const providers = [provider("saved-image"), provider("unknown-image", { status: "submitting", result: {} }),
    provider("foreign-image", { organizationId: "org-b" }), provider("rejected-image", { status: "failed" }), provider("exhausted")];
  const matches = (job, where) => (!where.id || job.id === where.id) && (!where.organizationId || job.organizationId === where.organizationId)
    && job.status === where.status && (!where.payload || typeof job.payload.weeklyPackId === "string")
    && (where.attempts === undefined || (typeof where.attempts === "number" ? job.attempts === where.attempts : job.attempts < where.attempts.lt))
    && (!where.updatedAt || (where.updatedAt.lt ? job.updatedAt < where.updatedAt.lt : job.updatedAt === where.updatedAt));
  const prisma = { $queryRaw: async () => [], job: {
    updateMany: async ({ where, data }) => { const rows = jobs.filter(job => matches(job, where)); for (const row of rows) Object.assign(row, data, { updatedAt: new Date() }); return { count: rows.length }; },
    findMany: async ({ where, take }) => {
      if (where.type === "IMAGE_PROVIDER_TASK") return providers.filter(row => where.id.in.includes(row.id));
      // Recently resumed work waits for the normal backoff before execution.
      if (where.status === "queued") return [];
      return jobs.filter(job => matches(job, where)).slice(0, take);
    },
  } };
  const { GET } = load("app/api/cron/weekly/route.ts", {
    "@prisma/client": prismaRuntime,
    "next/server": { NextResponse: Response }, "@/lib/prisma": { prisma },
    "@/app/api/jobs/run/route": { POST: () => { throw new Error("Backoff must apply to recovered work"); } },
  });
  process.env.CRON_SECRET = "test-cron"; process.env.WORKER_SECRET = "test-worker";
  const response = await GET(new Request("https://test.example/api/cron/weekly", { headers: { authorization: "Bearer test-cron" } }));
  const result = await response.json();
  assert.equal(result.expired, 8); assert.equal(result.resumed, 3);
  assert.deepEqual(jobs.filter(job => job.status === "queued").map(job => job.id), ["saved-image", "website", "copy"]);
  assert.equal(jobs.find(job => job.id === "not-weekly").status, "running");
  assert.ok(jobs.filter(job => job.status === "failed").every(job => job.progress === 100));
  const second = await (await GET(new Request("https://test.example/api/cron/weekly", { headers: { authorization: "Bearer test-cron" } }))).json();
  assert.equal(second.resumed, 0, "Concurrent/repeated cron passes must not resume an already claimed step twice");
});

test("ambiguous provider failures do not starve later recoverable work in the bounded scan", async () => {
  const old = new Date(Date.now() - 900_000);
  const jobs = Array.from({ length: 21 }, (_, index) => ({ id: `step-${String(index).padStart(2, '0')}`, organizationId: 'org',
    type: 'CREATE_EVERYTHING', status: 'failed', attempts: 1, updatedAt: old, payload: { weeklyPackId: 'pack' },
    result: index === 20 ? { generatedPack: { title: 'Already purchased copy' } } : null }));
  const prisma = { $queryRaw: async () => [], job: {
    updateMany: async ({ where, data }) => {
      const selected = jobs.filter(job => job.status === where.status && (!where.id || job.id === where.id)
        && (!where.updatedAt || (where.updatedAt.lt ? job.updatedAt < where.updatedAt.lt : job.updatedAt === where.updatedAt)));
      for (const job of selected) Object.assign(job, data, { updatedAt: new Date() });
      return { count: selected.length };
    },
    findMany: async ({ where, take }) => where.status === 'failed'
      ? jobs.filter(job => job.status === 'failed').sort((a, b) => a.updatedAt - b.updatedAt || a.id.localeCompare(b.id)).slice(0, take)
      : [],
  } };
  const { GET } = load('app/api/cron/weekly/route.ts', { 'next/server': { NextResponse: Response },
    '@prisma/client': prismaRuntime, '@/lib/prisma': { prisma }, '@/app/api/jobs/run/route': { POST: () => { throw Error('Only recovery is expected'); } } });
  process.env.CRON_SECRET = 'test-cron'; process.env.WORKER_SECRET = 'test-worker';
  const request = () => new Request('https://test.example/api/cron/weekly', { headers: { authorization: 'Bearer test-cron' } });
  assert.equal((await (await GET(request())).json()).resumed, 0);
  assert.equal((await (await GET(request())).json()).resumed, 1);
  assert.equal(jobs.find(job => job.id === 'step-20').status, 'queued');
});
