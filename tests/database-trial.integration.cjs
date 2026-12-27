// Explicit disposable database only; never falls back to production DATABASE_URL.
const test = require('node:test'), assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { load } = require('./helpers/weekly-load.cjs');
test('Postgres atomically activates one trial per card and serializes daily and scheduling allowances', {
  skip: !process.env.TEST_DATABASE_URL, timeout: 30000,
}, async () => {
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL });
  const suffix = randomUUID(), orgs = [`trial-a-${suffix}`, `trial-b-${suffix}`];
  const mocks = { '@/lib/prisma': { prisma } };
  const trial = load('lib/billing/trial.ts', mocks);
  const eligibility = load('lib/billing/trial-eligibility.ts', mocks);
  const { grantCreditsInTransaction } = load('lib/billing/grants.ts', mocks);
  const { reserveTrialSchedulingInTransaction } = load('lib/billing/trial-scheduling.ts', mocks);
  const cardHash = eligibility.identityHash(`card-${suffix}`);
  const applicants = orgs.map((organizationId, index) => ({ organizationId, userId: `owner-${index}-${suffix}`, email: `owner-${index}-${suffix}@example.test`, cardHash, subscriptionId: `sub_${index}_${suffix}` }));
  const identityIds = applicants.flatMap(person => Object.entries({ user: person.userId, email: person.email, card: cardHash }).map(([kind, value]) => `trial-identity:${kind}:${eligibility.identityHash(value).slice(0, 40)}`));
  const start = new Date(Date.now() - 1000);
  const activate = person => prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "organizationId" = ${person.organizationId} FOR UPDATE`;
    await eligibility.claimTrialIdentityInTransaction(tx, person);
    const result = await trial.activateTrialInTransaction(tx, { ...person, startsAt: start, plan: 'starter' });
    if (result.activated) await grantCreditsInTransaction(tx, person.organizationId, 100, `trial:${person.organizationId}`, 'trial');
    await tx.subscription.update({ where: { organizationId: person.organizationId }, data: { stripeSubscriptionId: person.subscriptionId, status: 'trialing', plan: 'starter' } });
    return person;
  }, { timeout: 15000 });
  try {
    for (const person of applicants) await prisma.$transaction(async tx => {
      await tx.organization.create({ data: { id: person.organizationId, name: 'Disposable trial fixture', slug: person.organizationId, subscription: { create: { credits: 0, plan: 'trial', status: 'trial_pending' } } } });
      await trial.createPendingTrialInTransaction(tx, person);
    });
    const attempts = await Promise.allSettled(applicants.map(activate));
    assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(attempts.find(result => result.status === 'rejected').reason.code, 'TRIAL_CARD_USED');
    const winner = attempts.find(result => result.status === 'fulfilled').value;
    const loser = applicants.find(person => person.organizationId !== winner.organizationId);
    assert.equal((await prisma.subscription.findUniqueOrThrow({ where: { organizationId: loser.organizationId } })).credits, 0);
    assert.equal((await trial.readManagedTrialAccess(loser.organizationId, prisma)).status, 'awaiting_card');
    assert.equal(await prisma.job.count({ where: { id: { in: identityIds } } }), 3, 'losing user/email claims roll back with the failed card claim');
    await activate(winner);
    assert.equal((await prisma.subscription.findUniqueOrThrow({ where: { organizationId: winner.organizationId } })).credits, 100);
    assert.equal(await prisma.creditGrant.count({ where: { organizationId: winner.organizationId } }), 1);
    const daily = await Promise.allSettled([1, 2, 3].map(index => prisma.$transaction(tx => trial.reserveTrialSlotInTransaction(tx, { organizationId: winner.organizationId, kind: 'image', requestId: `request-${index}`, jobId: `job-${index}` }))));
    assert.equal(daily.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal((await trial.readManagedTrialAccess(winner.organizationId, prisma)).record.claims.length, 1);
    const scheduled = await Promise.allSettled([1, 2, 3, 4, 5].map(index => prisma.$transaction(tx => reserveTrialSchedulingInTransaction(tx, { organizationId: winner.organizationId, contentItemId: `post-${index}` }))));
    assert.equal(scheduled.filter(result => result.status === 'fulfilled').length, 3);
    const claims = await prisma.job.findMany({ where: { organizationId: winner.organizationId, type: 'TRIAL_SCHEDULE_CLAIM' } });
    await prisma.$transaction(tx => reserveTrialSchedulingInTransaction(tx, { organizationId: winner.organizationId, contentItemId: claims[0].payload.contentItemId }));
    assert.equal(await prisma.job.count({ where: { organizationId: winner.organizationId, type: 'TRIAL_SCHEDULE_CLAIM' } }), 3);
  } finally {
    await prisma.$transaction([
      prisma.job.deleteMany({ where: { OR: [{ organizationId: { in: orgs } }, { id: { in: identityIds } }] } }),
      prisma.creditGrant.deleteMany({ where: { organizationId: { in: orgs } } }),
      prisma.creditLedger.deleteMany({ where: { organizationId: { in: orgs } } }),
      prisma.subscription.deleteMany({ where: { organizationId: { in: orgs } } }),
      prisma.organization.deleteMany({ where: { id: { in: orgs } } }),
    ]).finally(() => prisma.$disconnect());
  }
});
