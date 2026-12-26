const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { load } = require('./helpers/weekly-load.cjs');
const mode = load('lib/billing/mode.ts');
const json = { NextResponse: { json: (body, init) => new Response(JSON.stringify(body), init) } };
const testKey = 'sk_test_fixtureOnly', liveKey = 'rk_live_fixtureOnly';
const request = body => new Request('https://rumi.test', { method: 'POST', body: JSON.stringify(body) });

async function environment(values, run) {
  const keys = ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_TOPUP_SMALL_PRICE_ID', 'STRIPE_BILLING_MODE', 'VERCEL_ENV', 'NODE_ENV'];
  const before = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  for (const key of keys) if (values[key] === undefined) delete process.env[key]; else process.env[key] = values[key];
  try { return await run(); } finally {
    for (const [key, value] of Object.entries(before)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
}
const configured = values => ({ STRIPE_SECRET_KEY: testKey, STRIPE_WEBHOOK_SECRET: 'fixture-webhook', STRIPE_TOPUP_SMALL_PRICE_ID: 'price-topup', ...values });

test('deployment intent cannot be changed from live Production or test Preview by an override', () => {
  for (const type of ['sk', 'rk']) {
    assert.equal(mode.stripeBillingConfigurationValid({ VERCEL_ENV: 'production', STRIPE_SECRET_KEY: `${type}_live_fixtureOnly` }), true);
    assert.equal(mode.stripeBillingConfigurationValid({ VERCEL_ENV: 'production', STRIPE_SECRET_KEY: `${type}_test_fixtureOnly` }), false);
    for (const target of ['preview', 'development']) {
      assert.equal(mode.stripeBillingConfigurationValid({ VERCEL_ENV: target, STRIPE_SECRET_KEY: `${type}_test_fixtureOnly` }), true);
      assert.equal(mode.stripeBillingConfigurationValid({ VERCEL_ENV: target, STRIPE_SECRET_KEY: `${type}_live_fixtureOnly` }), false);
    }
  }
  assert.equal(mode.stripeBillingConfigurationValid({ VERCEL_ENV: 'production', STRIPE_BILLING_MODE: 'test', STRIPE_SECRET_KEY: testKey }), false);
  assert.equal(mode.stripeBillingConfigurationValid({ VERCEL_ENV: 'preview', STRIPE_BILLING_MODE: 'live', STRIPE_SECRET_KEY: liveKey }), false);
  assert.equal(mode.stripeBillingConfigurationValid({ STRIPE_BILLING_MODE: 'typo', STRIPE_SECRET_KEY: testKey }), false);
  assert.equal(mode.stripeBillingConfigurationValid({ STRIPE_SECRET_KEY: 'pk_test_fixtureOnly' }), false);
});

test('a production build can remain a sandbox, while a non-Vercel live deployment declares live mode', () => {
  const local = { NODE_ENV: 'production', STRIPE_SECRET_KEY: testKey };
  assert.equal(mode.expectedStripeLivemode(local), false);
  assert.equal(mode.stripeBillingConfigurationValid(local), true);
  assert.equal(mode.stripeBillingConfigurationValid({ NODE_ENV: 'production', STRIPE_SECRET_KEY: liveKey }), false);
  assert.equal(mode.stripeBillingConfigurationValid({ ...local, STRIPE_BILLING_MODE: 'live', STRIPE_SECRET_KEY: liveKey }), true);
});

test('retrieved prices and signed events require an explicit matching livemode boolean', () => {
  for (const [env, expected] of [[{ VERCEL_ENV: 'production', STRIPE_SECRET_KEY: liveKey }, true], [{ VERCEL_ENV: 'preview', STRIPE_SECRET_KEY: testKey }, false]]) {
    assert.equal(mode.stripeObjectMatchesBillingMode(expected, env), true);
    for (const rejected of [!expected, undefined, null, String(expected), 0, 1]) assert.equal(mode.stripeObjectMatchesBillingMode(rejected, env), false);
  }
});

test('subscription, credit and portal routes reject wrong-mode keys before any Stripe or database access', async () => {
  for (const values of [
    { VERCEL_ENV: 'production', STRIPE_SECRET_KEY: testKey },
    { VERCEL_ENV: 'preview', STRIPE_SECRET_KEY: liveKey },
    { VERCEL_ENV: 'production', STRIPE_SECRET_KEY: liveKey, STRIPE_BILLING_MODE: 'test' },
  ]) await environment(configured(values), async () => {
    let providerCalls = 0;
    class Stripe { constructor() { providerCalls++; } }
    const mocks = {
      stripe: Stripe, 'next/server': json,
      '@/lib/auth/context': { tenantContext: async () => ({ organizationId: 'org', role: 'owner' }) },
      '@/lib/prisma': { prisma: {} },
      '@/lib/billing/packages': { PACKAGE_KEYS: ['starter'], configuredPlanPrice: () => 'price-intro' },
    };
    for (const [path, body] of [['checkout', { plan: 'starter' }], ['topup', { pack: 'small' }], ['portal', {}]]) {
      const api = load(`app/api/billing/${path}/route.ts`, mocks);
      const response = await api.POST(request(body));
      assert.equal(response.status, 503, path);
      assert.doesNotMatch(await response.text(), /fixtureOnly/);
    }
    assert.equal(providerCalls, 0);
  });
});

function subscriptionFixture(price, values) {
  const counts = { customers: 0, sessions: 0, transactions: 0 };
  const sub = { organizationId: 'org', status: 'trialing', stripeCustomerId: null };
  class Stripe {
    prices = { retrieve: async () => price };
    customers = { create: async () => { counts.customers++; return { id: 'cus' }; } };
    subscriptions = { list: async () => ({ data: [] }) };
    checkout = { sessions: { list: async () => ({ data: [] }), create: async options => {
      counts.sessions++;
      assert.equal(options.metadata.organizationId, 'org');
      assert.equal(options.line_items[0].price, 'price-intro');
      return { url: 'https://checkout.stripe.com/fixture' };
    } } };
  }
  const tx = { $queryRaw: async () => [], subscription: { findUniqueOrThrow: async () => sub } };
  const api = load('app/api/billing/checkout/route.ts', {
    stripe: Stripe, 'next/server': json,
    '@/lib/auth/context': { tenantContext: async () => ({ organizationId: 'org', role: 'owner', organization: { name: 'Fixture' } }) },
    '@/lib/prisma': { prisma: { subscription: { findUnique: async () => sub, update: async ({ data }) => Object.assign(sub, data) }, $transaction: fn => { counts.transactions++; return fn(tx); } } },
    '@/lib/billing/packages': { PACKAGE_KEYS: ['starter'], PACKAGE_CATALOG: { starter: { priceUsd: 19 } }, configuredPlanPrice: () => 'price-intro' },
    '@/lib/billing/access': { canManageBilling: () => true, billingBaseUrl: () => 'https://rumi.test' },
  });
  return { counts, send: () => environment(configured(values), () => api.POST(request({ plan: 'starter' }))) };
}
const recurring = { active: true, livemode: false, type: 'recurring', billing_scheme: 'per_unit', currency: 'usd', unit_amount: 1900, recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' } };

test('a wrong-mode or non-flat subscription price creates neither customers nor checkout sessions', async () => {
  const invalid = [
    { livemode: true }, { livemode: undefined }, { type: 'one_time' }, { billing_scheme: 'tiered' },
    { recurring: { interval: 'month', interval_count: 1, usage_type: 'metered' } },
    { transform_quantity: { divide_by: 10, round: 'up' } }, { custom_unit_amount: { enabled: true } },
  ];
  for (const change of invalid) {
    const f = subscriptionFixture({ ...recurring, ...change }, { VERCEL_ENV: 'preview' });
    assert.equal((await f.send()).status, 503, JSON.stringify(change));
    assert.deepEqual(f.counts, { customers: 0, sessions: 0, transactions: 0 });
  }
  const liveMismatch = subscriptionFixture(recurring, { VERCEL_ENV: 'production', STRIPE_SECRET_KEY: liveKey });
  assert.equal((await liveMismatch.send()).status, 503);
  assert.equal(liveMismatch.counts.sessions, 0);
});

test('matching live Production and test Preview monthly licensed prices open exactly one checkout', async () => {
  for (const [values, livemode] of [[{ VERCEL_ENV: 'production', STRIPE_SECRET_KEY: liveKey }, true], [{ VERCEL_ENV: 'preview' }, false], [{ NODE_ENV: 'production' }, false]]) {
    const f = subscriptionFixture({ ...recurring, livemode }, values);
    assert.equal((await f.send()).status, 200);
    assert.deepEqual(f.counts, { customers: 1, sessions: 1, transactions: 1 });
  }
});

test('credit checkout rejects a cross-mode fixed price before opening a session', async () => environment(configured({ VERCEL_ENV: 'preview' }), async () => {
  let sessions = 0;
  class Stripe {
    prices = { retrieve: async () => ({ active: true, livemode: true, type: 'one_time', billing_scheme: 'per_unit', currency: 'usd', unit_amount: 500 }) };
    checkout = { sessions: { create: async () => { sessions++; } } };
  }
  const api = load('app/api/billing/topup/route.ts', {
    stripe: Stripe, 'next/server': json,
    '@/lib/auth/context': { tenantContext: async () => ({ organizationId: 'org', role: 'owner' }) },
    '@/lib/billing/access': { canManageBilling: () => true, billingBaseUrl: () => 'https://rumi.test' },
  });
  assert.equal((await api.POST(request({ pack: 'small' }))).status, 503);
  assert.equal(sessions, 0);
}));

test('billing preflight rejects a test key in Vercel Production without printing it', () => {
  const readiness = load('lib/operations/readiness.ts');
  assert.equal(readiness.configurationChecks({ VERCEL_ENV: 'production', STRIPE_SECRET_KEY: testKey }, true).STRIPE_BILLING_MODE, false);
  assert.equal(readiness.configurationChecks({ VERCEL_ENV: 'preview', STRIPE_SECRET_KEY: testKey }, true).STRIPE_BILLING_MODE, true);
  const run = spawnSync(process.execPath, ['scripts/readiness-check.cjs', '--billing'], { encoding: 'utf8', env: { ...process.env, VERCEL_ENV: 'production', STRIPE_SECRET_KEY: testKey } });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /STRIPE_BILLING_MODE/);
  assert.doesNotMatch(run.stderr + run.stdout, /fixtureOnly/);
});
