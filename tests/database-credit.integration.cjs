// Runs only against the explicitly supplied disposable TEST_DATABASE_URL.
// The production DATABASE_URL is deliberately not a fallback.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { load } = require('./helpers/weekly-load.cjs');

test('Postgres serializes concurrent invoice grants and prevents credit overdrafts', {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 30000,
}, async () => {
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL });
  const suffix = randomUUID();
  const organizationId = `credit-integration-${suffix}`;
  try {
    await prisma.organization.create({ data: { id: organizationId, name: 'Disposable credit integration', slug: organizationId, subscription: { create: { credits: 10, plan: 'starter', status: 'active' } } } });
    const mocks = { '@/lib/prisma': { prisma } };
    const { applyBillingEvent } = load('lib/billing/events.ts', mocks);
    const { spendCredits } = load('lib/services/credits.ts', mocks);
    const action = { organizationId, grant: { source: 'topup', pack: 'small', reference: `checkout:${suffix}` } };
    const event = id => ({ id: `${suffix}-${id}`, type: 'checkout.session.completed' });
    // Different Stripe event IDs for one purchase still grant only once.
    await Promise.all([1, 2, 3].map(id => prisma.$transaction(tx => applyBillingEvent(tx, event(id), action))));
    let sub = await prisma.subscription.findUniqueOrThrow({ where: { organizationId } });
    assert.equal(sub.credits, 260);
    assert.equal(await prisma.creditGrant.count({ where: { organizationId } }), 1);
    assert.equal(await prisma.creditLedger.count({ where: { organizationId } }), 1);
    // Replaying the exact event also leaves the ledger untouched.
    const replay = await prisma.$transaction(tx => applyBillingEvent(tx, event(1), action));
    assert.equal(replay.duplicate, true);
    const spends = await Promise.allSettled([spendCredits(organizationId, 200, 'integration'), spendCredits(organizationId, 200, 'integration')]);
    assert.equal(spends.filter(result => result.status === 'fulfilled').length, 1);
    const rejection = spends.find(result => result.status === 'rejected');
    assert.match(rejection.reason.message, /INSUFFICIENT_CREDITS/);
    sub = await prisma.subscription.findUniqueOrThrow({ where: { organizationId } });
    assert.equal(sub.credits, 60);
    const ledger = await prisma.creditLedger.findMany({ where: { organizationId }, orderBy: { createdAt: 'asc' } });
    assert.equal(ledger.length, 2);
    assert.equal(ledger.reduce((total, row) => total + row.delta, 10), sub.credits);
  } finally {
    // Every record is scoped to the generated fixture workspace.
    await prisma.$transaction([
      prisma.billingEvent.deleteMany({ where: { organizationId } }),
      prisma.creditGrant.deleteMany({ where: { organizationId } }),
      prisma.creditLedger.deleteMany({ where: { organizationId } }),
      prisma.subscription.deleteMany({ where: { organizationId } }),
      prisma.organization.deleteMany({ where: { id: organizationId } }),
    ]).finally(() => prisma.$disconnect());
  }
});

test('Postgres enforces weekly worker limits across overlapping dispatches', {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 30000,
}, async () => {
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL });
  const prefix = `weekly-integration-${randomUUID()}`;
  const jobs = Array.from({ length: 20 }, (_, workspace) =>
    Array.from({ length: 3 }, (_, step) => ({
      id: `${prefix}-${workspace}-${step}`,
      organizationId: `${prefix}-${workspace}`,
      type: 'GENERATE_IMAGE',
      payload: { weeklyPackId: `${prefix}-${workspace}` },
    })),
  ).flat();
  const { claimWeeklyJob, dispatchWeeklyJobs } = load('lib/weekly/queue.ts', {
    '@/lib/prisma': { prisma },
  });
  const { id, organizationId } = jobs[0];
  const fixture = { organizationId: { startsWith: prefix } };

  try {
    await prisma.job.createMany({ data: jobs });
    assert.equal(await claimWeeklyJob(jobs[3].organizationId, id), false);
    const duplicate = await Promise.all([claimWeeklyJob(organizationId, id), claimWeeklyJob(organizationId, id)]);
    assert.equal(duplicate.filter(Boolean).length, 1);
    const ownWorkspace = await Promise.all(jobs.slice(1, 3).map(job => claimWeeklyJob(organizationId, job.id)));
    assert.equal(ownWorkspace.filter(Boolean).length, 1);

    async function runJob(request) {
      const { organizationId: candidateWorkspace, jobId } = await request.json();
      const claimed = await claimWeeklyJob(candidateWorkspace, jobId);
      return Response.json({ status: claimed ? 'succeeded' : 'idle' });
    }
    const dispatch = () => dispatchWeeklyJobs('https://test.invalid/api/cron/weekly', 'test-secret', runJob, { maxBatches: 1 });
    const results = await Promise.all([dispatch(), dispatch()]);
    assert.equal(results.reduce((total, result) => total + result.completed, 0), 6);
    const running = await prisma.job.findMany({ where: { ...fixture, status: 'running' } });
    assert.equal(running.length, 8);
    assert.equal(new Set(running.map(job => job.organizationId)).size, 7, 'first slots for distinct workspaces take priority');
    assert.ok(running.every(job => job.attempts === 1));
    assert.equal((await dispatch()).attempted, 0);

    await prisma.job.updateMany({ where: { ...fixture, status: 'running' }, data: { status: 'succeeded' } });
    assert.equal((await dispatch()).completed, 8);
    const served = new Set(running.map(job => job.organizationId));
    const nextWave = await prisma.job.findMany({ where: { ...fixture, status: 'running' }, select: { organizationId: true } });
    assert.ok(nextWave.every(job => !served.has(job.organizationId)), 'workspaces getting their first draft go ahead of recently served workspaces');
  } finally {
    await prisma.job.deleteMany({ where: fixture }).finally(() => prisma.$disconnect());
  }
});
