const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/legacy-access-load.cjs');

function fixture(plan = 'starter', status = 'active') {
  const rows = [], links = [], subscriptions = new Map([['org', { plan, status }]]), locks = new Map();
  let reads = 0, seq = 0;
  const matches = (row, where) => Object.entries(where).every(([key, value]) => value && typeof value === 'object' && 'in' in value ? value.in.includes(row[key]) : row[key] === value);
  const prisma = {
    subscription: { findUnique: async ({ where }) => { reads++; return subscriptions.get(where.organizationId) || null; } },
    socialConnection: {
      findFirst: async ({ where }) => rows.find(row => matches(row, where)) || null,
      count: async ({ where }) => { await new Promise(resolve => setImmediate(resolve)); return rows.filter(row => matches(row, where)).length; },
      create: async ({ data }) => { const row = { id: 'account-' + ++seq, ...data }; rows.push(row); return row; },
      update: async ({ where, data }) => Object.assign(rows.find(row => row.id === where.id), data),
    },
    clientWorkspace: {
      findUnique: async ({ where }) => links.find(row => matches(row, where.agencyOrganizationId_clientOrganizationId)) || null,
      count: async ({ where }) => { await new Promise(resolve => setImmediate(resolve)); return links.filter(row => matches(row, where)).length; },
      upsert: async ({ where, create, update }) => { const existing = links.find(row => matches(row, where.agencyOrganizationId_clientOrganizationId)); if (existing) return Object.assign(existing, update); const row = { id: 'client-' + ++seq, ...create }; links.push(row); return row; },
    },
    $transaction: async run => {
      const held = new Set(), release = [];
      const tx = { ...prisma, $executeRaw: async (_query, key) => {
        if (held.has(key)) return;
        const previous = locks.get(key) || Promise.resolve(); let unlock;
        const gate = new Promise(resolve => { unlock = resolve; }); locks.set(key, gate);
        await previous; held.add(key); release.push(unlock);
      } };
      try { return await run(tx); } finally { release.reverse().forEach(unlock => unlock()); }
    },
  };
  const mocks = { '@/lib/prisma': { prisma } };
  const { socialAccountForSave, clientLinkForSave, WorkspacePlanLimitError } = load('lib/billing/workspace-limits.ts', mocks);
  const save = load('lib/social/save-account.ts', mocks).saveProviderAccount;
  const seed = (provider, externalId, extra = {}) => { const row = { id: 'seed-' + ++seq, organizationId: 'org', provider, externalId, status: 'connected', encryptedToken: 'old-token', ...extra }; rows.push(row); return row; };
  const client = (clientOrganizationId, extra = {}) => { const row = { id: 'link-' + ++seq, agencyOrganizationId: 'org', clientOrganizationId, displayName: clientOrganizationId, status: 'active', ...extra }; links.push(row); return row; };
  const link = target => prisma.$transaction(async tx => { await clientLinkForSave(tx, 'org', target); return tx.clientWorkspace.upsert({ where: { agencyOrganizationId_clientOrganizationId: { agencyOrganizationId: 'org', clientOrganizationId: target } }, update: { displayName: 'Updated', status: 'active' }, create: { agencyOrganizationId: 'org', clientOrganizationId: target, displayName: target, status: 'active' } }); });
  return { rows, links, subscriptions, prisma, mocks, seed, client, save, link, socialAccountForSave, clientLinkForSave, WorkspacePlanLimitError, reads: () => reads };
}

test('mixed-provider concurrent additions cannot both consume the last shared account slot', async () => {
  const f = fixture(); f.seed('facebook', 'page');
  const results = await Promise.allSettled([f.save('org', 'youtube', 'channel', 'Channel', 'token'), f.save('org', 'tiktok', 'creator', 'Creator', 'token')]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected' && result.reason.resource === 'social_accounts').length, 1);
  assert.equal(f.rows.length, 2);
});

test('each package uses the single catalog limit and trial status uses Trial allowances', async () => {
  for (const [plan, status, limit] of [['starter', 'active', 2], ['creator', 'active', 5], ['business', 'active', 15], ['agency', 'active', 75], ['agency', 'trialing', 2]]) {
    const f = fixture(plan, status); for (let n = 0; n < limit; n++) f.seed('instagram', 'account-' + n);
    await assert.rejects(f.save('org', 'youtube', 'new', 'New', 'token'), error => error.resource === 'social_accounts');
    assert.equal(f.rows.length, limit);
  }
});

test('same-account reconnect preserves identity and succeeds for a legacy over-limit workspace', async () => {
  const f = fixture(); const account = f.seed('youtube', 'same'); f.seed('facebook', 'page'); f.seed('instagram', 'ig');
  const foreign = f.seed('youtube', 'same', { organizationId: 'other' });
  const saved = await f.save('org', 'youtube', 'same', 'Renamed', 'new-token');
  assert.equal(saved.id, account.id); assert.equal(saved.encryptedToken, 'new-token'); assert.equal(f.rows.length, 4);
  assert.equal(foreign.encryptedToken, 'old-token');
  await assert.rejects(f.save('org', 'youtube', 'different', 'New', 'token'));
});

test('app configuration, admin-only sandbox, disconnected history and other tenants do not consume live slots', async () => {
  const f = fixture(); f.seed('facebook', 'page'); f.seed('x_app', 'config', { status: 'configured' }); f.seed('tiktok_sandbox', 'test'); f.seed('instagram', 'old', { status: 'disconnected' }); f.seed('youtube', 'foreign', { organizationId: 'other' });
  await f.save('org', 'youtube', 'new', 'Channel', 'token');
  await assert.rejects(f.save('org', 'tiktok', 'new', 'Creator', 'token'));
  assert.equal(f.rows.filter(row => row.provider === 'youtube' && row.organizationId === 'org').length, 1);
});

test('a linked X account consumes a customer slot while verified administrator recovery remains available', async () => {
  const f = fixture(); f.seed('facebook', 'page'); f.seed('x', 'linked', { status: 'linked' });
  await assert.rejects(f.save('org', 'youtube', 'new', 'New', 'token'));
  await f.save('org', 'youtube', 'admin-recovery', 'Recovery', 'token', true);
  assert.equal(f.rows.length, 3);
});

test('missing subscriptions fail closed for new customer additions but not existing reconnections', async () => {
  const f = fixture(); f.subscriptions.clear(); const account = f.seed('youtube', 'same');
  await f.save('org', 'youtube', 'same', 'Same', 'new-token'); assert.equal(account.encryptedToken, 'new-token');
  await assert.rejects(f.save('org', 'tiktok', 'new', 'New', 'token'), /needs a plan/);
});

test('concurrent client links cannot overrun the Agency limit and tenant counts stay separate', async () => {
  const f = fixture('agency'); for (let n = 0; n < 24; n++) f.client('client-' + n);
  f.client('foreign', { agencyOrganizationId: 'other' });
  const results = await Promise.allSettled([f.link('new-a'), f.link('new-b')]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected' && result.reason.resource === 'clients').length, 1);
  assert.equal(f.links.filter(row => row.agencyOrganizationId === 'org').length, 25);
});

test('non-Agency and trial workspaces cannot add clients; legacy active links remain editable after downgrade', async () => {
  for (const [plan, status] of [['starter', 'active'], ['creator', 'active'], ['business', 'active'], ['agency', 'trialing']]) {
    const f = fixture(plan, status); await assert.rejects(f.link('new'), error => error.resource === 'clients');
    f.client('existing'); await f.link('existing'); assert.equal(f.links.length, 1); assert.equal(f.links[0].displayName, 'Updated');
    f.client('inactive', { status: 'inactive' }); await assert.rejects(f.link('inactive')); assert.equal(f.links[1].status, 'inactive');
  }
});

test('client route ignores a customer-supplied administrator flag and returns a useful limit error', async () => {
  const f = fixture();
  const api = load('app/api/agency/clients/route.ts', { ...f.mocks, 'next/server': { NextResponse: { json: Response.json } }, '@/lib/auth/context': { tenantContext: async id => ({ userId: 'customer', organizationId: id || 'org', role: 'owner', isSuperAdmin: false, organization: { status: 'active' } }) } });
  const response = await api.POST(new Request('https://app.test/api/agency/clients', { method: 'POST', headers: { origin: 'https://app.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ organizationId: 'org', clientOrganizationId: 'new', displayName: 'New client', isSuperAdmin: true }) }));
  assert.equal(response.status, 403); assert.match((await response.json()).error, /plan does not include/); assert.equal(f.links.length, 0);
});

test('restoring disconnected history consumes a slot and cannot be cycled past the cap', async () => {
  const f = fixture(); const history = f.seed('youtube', 'history', { status: 'disconnected', encryptedToken: null });
  f.seed('facebook', 'page'); f.seed('instagram', 'ig');
  await assert.rejects(f.save('org', 'youtube', 'history', 'Restored', 'new-token'), error => error.resource === 'social_accounts');
  assert.equal(history.status, 'disconnected'); assert.equal(history.encryptedToken, null); assert.equal(f.rows.length, 3);
  f.rows.find(row => row.provider === 'instagram').status = 'disconnected';
  const restored = await f.save('org', 'youtube', 'history', 'Restored', 'new-token');
  assert.equal(restored.id, history.id); assert.equal(history.status, 'connected'); assert.equal(f.rows.length, 3);
  await assert.rejects(f.save('org', 'instagram', 'ig', 'Restore second history', 'new-token'));
});
