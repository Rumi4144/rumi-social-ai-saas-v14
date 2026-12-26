// Every write is scoped to a generated fixture on explicitly supplied TEST_DATABASE_URL.
// This file never falls back to the application's DATABASE_URL.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { load } = require('./helpers/weekly-load.cjs');

async function fixture(run) {
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL });
  const id = 'limits-integration-' + randomUUID();
  const mocks = { '@/lib/prisma': { prisma }, '@/lib/security/crypto': { encryptSecret: () => 'fixture-token' } };
  const services = {
    ...load('lib/billing/workspace-limits.ts', mocks),
    ...load('lib/social/save-account.ts', mocks),
    ...load('lib/social/facebook-connection.ts', mocks),
  };
  try {
    await prisma.organization.create({ data: { id, name: 'Disposable plan-limit integration', slug: id, subscription: { create: { plan: 'starter', status: 'active', credits: 0 } } } });
    await run(prisma, id, services);
  } finally {
    await prisma.$transaction([
      prisma.socialConnection.deleteMany({ where: { organizationId: id } }),
      prisma.clientWorkspace.deleteMany({ where: { agencyOrganizationId: id } }),
      prisma.subscription.deleteMany({ where: { organizationId: id } }),
      prisma.organization.deleteMany({ where: { id } }),
    ]).finally(() => prisma.$disconnect());
  }
}

const options = { skip: !process.env.TEST_DATABASE_URL, timeout: 30000 };
test('Postgres serializes mixed-provider callbacks competing for the last plan slot', options, () => fixture(async (db, organizationId, service) => {
  const saved = await db.socialConnection.create({ data: { organizationId, provider: 'youtube', externalId: 'existing', accountName: 'Existing', status: 'connected', encryptedToken: 'original' } });
  const results = await Promise.allSettled([
    service.saveProviderAccount(organizationId, 'tiktok', 'creator', 'Creator', 'fixture-token'),
    db.$transaction(tx => service.saveFacebookPage(tx, organizationId, {}, { id: 'page', name: 'Page', accessToken: 'fixture-token' })),
    db.$transaction(async tx => {
      await service.socialAccountForSave(tx, organizationId, 'x', 'account');
      return tx.socialConnection.create({ data: { organizationId, provider: 'x', externalId: 'account', status: 'connected', encryptedToken: 'fixture-token' } });
    }, { isolationLevel: 'ReadCommitted' }),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected' && result.reason.resource === 'social_accounts').length, 2);
  assert.equal(await db.socialConnection.count({ where: { organizationId } }), 2);
  // A downgraded/legacy over-limit workspace must retain reconnection capability.
  await db.socialConnection.create({ data: { organizationId, provider: 'instagram', externalId: 'legacy', status: 'connected' } });
  await service.saveProviderAccount(organizationId, 'youtube', 'existing', 'Renamed', 'refreshed');
  assert.equal((await db.socialConnection.findUniqueOrThrow({ where: { id: saved.id } })).encryptedToken, 'refreshed');
  assert.equal(await db.socialConnection.count({ where: { organizationId } }), 3);
  await assert.rejects(service.saveProviderAccount(organizationId, 'youtube', 'new', 'New', 'fixture-token'), error => error.resource === 'social_accounts');
  await db.socialConnection.update({ where: { id: saved.id }, data: { status: 'disconnected', encryptedToken: null } });
  await assert.rejects(service.saveProviderAccount(organizationId, 'youtube', 'existing', 'Restore', 'fixture-token'), error => error.resource === 'social_accounts');
  const other = await db.socialConnection.findFirstOrThrow({ where: { organizationId, id: { not: saved.id }, status: 'connected' } });
  await db.socialConnection.update({ where: { id: other.id }, data: { status: 'disconnected' } });
  const restored = await service.saveProviderAccount(organizationId, 'youtube', 'existing', 'Restore', 'fixture-token');
  assert.equal(restored.id, saved.id);
  assert.equal(await db.socialConnection.count({ where: { organizationId } }), 3);
}));

test('Postgres rolls back a Facebook Page batch that would exceed the account limit', options, () => fixture(async (db, organizationId, service) => {
  await db.socialConnection.create({ data: { organizationId, provider: 'youtube', externalId: 'existing', status: 'connected' } });
  await assert.rejects(db.$transaction(async tx => {
    for (const id of ['page-one', 'page-two']) await service.saveFacebookPage(tx, organizationId, {}, { id, name: id, accessToken: 'fixture-token' });
  }), error => error.resource === 'social_accounts');
  assert.equal(await db.socialConnection.count({ where: { organizationId } }), 1);
  assert.equal(await db.socialConnection.count({ where: { organizationId, provider: 'facebook' } }), 0);
}));

test('Postgres serializes client additions at the Agency limit and preserves legacy links after downgrade', options, () => fixture(async (db, agencyOrganizationId, service) => {
  await db.subscription.update({ where: { organizationId: agencyOrganizationId }, data: { plan: 'agency' } });
  await db.clientWorkspace.createMany({ data: Array.from({ length: 24 }, (_, index) => ({ agencyOrganizationId, clientOrganizationId: 'fixture-client-' + index, displayName: 'Fixture client' })) });
  const save = clientOrganizationId => db.$transaction(async tx => {
    await service.clientLinkForSave(tx, agencyOrganizationId, clientOrganizationId);
    return tx.clientWorkspace.upsert({ where: { agencyOrganizationId_clientOrganizationId: { agencyOrganizationId, clientOrganizationId } }, update: { displayName: 'Renamed' }, create: { agencyOrganizationId, clientOrganizationId, displayName: 'Fixture client' } });
  });
  const results = await Promise.allSettled([save('fixture-new-a'), save('fixture-new-b')]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected' && result.reason.resource === 'clients').length, 1);
  assert.equal(await db.clientWorkspace.count({ where: { agencyOrganizationId } }), 25);
  await db.subscription.update({ where: { organizationId: agencyOrganizationId }, data: { plan: 'starter' } });
  await save('fixture-client-0');
  assert.equal((await db.clientWorkspace.findUniqueOrThrow({ where: { agencyOrganizationId_clientOrganizationId: { agencyOrganizationId, clientOrganizationId: 'fixture-client-0' } } })).displayName, 'Renamed');
  await assert.rejects(save('fixture-after-downgrade'), error => error.resource === 'clients');
  assert.equal(await db.clientWorkspace.count({ where: { agencyOrganizationId } }), 25);
}));
