const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/weekly-load.cjs');
async function environment(fn) {
  const values = { FIVE_DAY_TRIAL_ENABLED: 'true', STRIPE_SECRET_KEY: 'rk_test_fixture', STRIPE_BILLING_MODE: 'test', VERCEL_ENV: 'development' };
  const old = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  try { return await fn(); } finally { for (const [key, value] of Object.entries(old)) if (value === undefined) delete process.env[key]; else process.env[key] = value; }
}
function fixture() {
  const rows = new Map(), calls = { create: [], expired: [] };
  let fail = null, cardOnly = true, subscriptions = [], open = [];
  const job = {
    findUnique: async ({ where }) => rows.get(where.id) || null,
    upsert: async ({ where, create, update }) => { const row = rows.has(where.id) ? { ...rows.get(where.id), ...update } : create; rows.set(where.id, structuredClone(row)); return row; },
    update: async ({ where, data }) => { assert.ok(rows.has(where.id)); const row = { ...rows.get(where.id), ...data }; rows.set(where.id, structuredClone(row)); return row; },
  };
  const tx = { $queryRaw: async () => [], subscription: { findUniqueOrThrow: async () => ({ stripeCustomerId: 'cus_owner' }) } };
  const stripe = { subscriptions: { list: async () => ({ data: subscriptions, has_more: false }) }, checkout: { sessions: {
    list: async () => ({ data: open, has_more: false }),
    retrieve: async id => { const found = open.find(row => row.id === id); return found || { id, mode: 'subscription', status: 'expired' }; },
    expire: async id => { calls.expired.push(id); open = open.filter(row => row.id !== id); },
    create: async (params, options) => {
      // Receipt must already be committed outside the caller transaction before provider access.
      assert.equal(rows.size, 1); assert.ok(['preparing', 'unknown'].includes([...rows.values()][0].status));
      calls.create.push({ params: structuredClone(params), options });
      if (fail) throw fail;
      return { id: 'cs_owned', mode: 'subscription', status: 'open', livemode: false, url: 'https://checkout.stripe.test/owned', payment_method_types: cardOnly ? ['card'] : ['card', 'link'] };
    },
  } } };
  const api = load('lib/billing/trial-checkout.ts', {
    '@/lib/prisma': { prisma: { job, $transaction: async fn => fn(tx) } },
    './trial': { readManagedTrialAccess: async () => ({ managed: true, status: 'awaiting_card', record: { userId: 'owner' } }) },
    './packages': { PACKAGE_KEYS: ['starter'], PACKAGE_CATALOG: { starter: { priceUsd: 19 } }, configuredPlanPrice: () => 'price_intro' },
    './access': { billingBaseUrl: () => 'https://rumi.test' },
  });
  const start = () => api.createManagedTrialCheckout(stripe, { organizationId: 'org', userId: 'owner' }, 'starter', 'cus_owner');
  return { api, start, rows, calls, fail: value => { fail = value; }, cards: value => { cardOnly = value; }, subscriptions: value => { subscriptions = value; }, open: value => { open = value; } };
}

test('managed Checkout records five-day automatic renewal consent and requires a card with no immediate subscription charge', async () => environment(async () => {
  const f = fixture(); assert.equal((await f.start()).url, 'https://checkout.stripe.test/owned');
  const { params, options } = f.calls.create[0], row = [...f.rows.values()][0];
  assert.equal(params.payment_method_collection, 'always');
  assert.equal(params.subscription_data.trial_period_days, 5);
  assert.equal(params.subscription_data.trial_settings.end_behavior.missing_payment_method, 'cancel');
  assert.equal(params.payment_method_types, undefined);
  assert.equal(params.excluded_payment_method_types.includes('link'), false);
  assert.equal(params.wallet_options.link.display, 'never');
  assert.match(params.custom_text.submit.message, /5 days.*\$19 USD\/month automatically unless canceled/);
  assert.equal(params.success_url, 'https://rumi.test/trial?checkout=return');
  assert.equal(params.metadata.trial_attempt, row.payload.attemptId);
  assert.equal(JSON.stringify(params.metadata), JSON.stringify(params.subscription_data.metadata));
  assert.equal(options.apiVersion, f.api.TRIAL_CHECKOUT_API_VERSION);
  assert.equal(row.payload.acceptedMonthlyAmountCents, 1900);
  assert.equal(row.status, 'open'); assert.equal(row.payload.sessionId, 'cs_owned');
}));

test('ambiguous provider result retains the exact durable request and idempotency key for recovery', async () => environment(async () => {
  const f = fixture(); f.fail(new Error('network reply lost'));
  await assert.rejects(f.start(), /confirmation is delayed/);
  assert.equal([...f.rows.values()][0].status, 'unknown');
  f.fail(null); await f.start();
  assert.equal(f.calls.create[0].options.idempotencyKey, f.calls.create[1].options.idempotencyKey);
  assert.equal(JSON.stringify(f.calls.create[0].params), JSON.stringify(f.calls.create[1].params));
}));

test('unknown checkout beyond Stripe idempotency retention cannot create another subscription', async () => environment(async () => {
  const f = fixture(); f.fail(new Error('network reply lost')); await assert.rejects(f.start());
  [...f.rows.values()][0].payload.acceptedAt = new Date(Date.now() - 24 * 3600_000).toISOString();
  f.fail(null); await assert.rejects(f.start(), /previous trial checkout needs confirmation/);
  assert.equal(f.calls.create.length, 1);
}));

test('non-card Checkout is expired before any URL is returned', async () => environment(async () => {
  const f = fixture(); f.cards(false); await assert.rejects(f.start(), /Card-only trial checkout needs configuration/);
  assert.equal(f.calls.expired[0], 'cs_owned');
  assert.equal([...f.rows.values()][0].status, 'failed');
}));

test('existing owned trial is reconciled and another subscription blocks new checkout', async () => environment(async () => {
  const f = fixture(); f.subscriptions([{ id: 'sub_trial', status: 'trialing', metadata: { trial_program: 'five_day_daily_v1', organizationId: 'org' } }]);
  assert.equal((await f.start()).url, 'https://rumi.test/trial?checkout=return'); assert.equal(f.calls.create.length, 0);
  f.subscriptions([{ id: 'sub_paid', status: 'active', metadata: {} }]);
  await assert.rejects(f.start(), /Manage subscription/); assert.equal(f.calls.create.length, 0);
}));

test('rollout remains closed until billing configuration is explicitly enabled', async () => environment(async () => {
  const f = fixture(); process.env.FIVE_DAY_TRIAL_ENABLED = 'false';
  await assert.rejects(f.start(), /being prepared/); assert.equal(f.calls.create.length, 0); assert.equal(f.rows.size, 0);
}));
