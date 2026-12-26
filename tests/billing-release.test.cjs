const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/weekly-load.cjs');
const json = { NextResponse: { json: (body, init) => new Response(JSON.stringify(body), init) } };
async function environment(values, run) {
  const old = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  try { return await run(); } finally { for (const [key, value] of Object.entries(old)) if (value === undefined) delete process.env[key]; else process.env[key] = value; }
}
const credentials = { STRIPE_SECRET_KEY: 'unit-secret', STRIPE_WEBHOOK_SECRET: 'unit-webhook', STRIPE_TOPUP_SMALL_PRICE_ID: 'price-small' };
const request = body => new Request('https://rumi.test', { method: 'POST', body: JSON.stringify(body) });

test('billing preview return URLs preserve preview cookies and fail without a preview host', () => {
  const { billingBaseUrl } = load('lib/billing/access.ts');
  const env = { NEXT_PUBLIC_APP_URL: 'https://rumisocialai.com', VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: 'branch.vercel.app', VERCEL_URL: 'build.vercel.app' };
  assert.equal(billingBaseUrl(env), 'https://branch.vercel.app');
  assert.equal(billingBaseUrl({ ...env, VERCEL_BRANCH_URL: '' }), 'https://build.vercel.app');
  assert.throws(() => billingBaseUrl({ ...env, VERCEL_BRANCH_URL: '', VERCEL_URL: '' }), /preview return address/);
  assert.equal(billingBaseUrl({ ...env, VERCEL_ENV: 'production' }), 'https://rumisocialai.com');
});

test('both paid checkout routes fail closed before Stripe access when webhook signing is absent', async () => {
  await environment({ ...credentials, STRIPE_WEBHOOK_SECRET: '   ' }, async () => {
    let stripeCalls = 0;
    class Stripe { constructor() { stripeCalls++; } }
    const mocks = {
      stripe: Stripe, 'next/server': json,
      '@/lib/auth/context': { tenantContext: async () => ({ organizationId: 'org', role: 'owner' }) },
      '@/lib/prisma': { prisma: {} },
      '@/lib/billing/packages': { PACKAGE_KEYS: ['starter'], configuredPlanPrice: () => 'price-intro' },
    };
    for (const [path, body] of [['checkout', { plan: 'starter' }], ['topup', { pack: 'small' }]]) {
      const api = load(`app/api/billing/${path}/route.ts`, mocks);
      assert.equal((await api.POST(request(body))).status, 503);
    }
    assert.equal(stripeCalls, 0);
  });
});

test('credit top-ups validate the configured fixed one-time USD price before opening checkout', async () => {
  await environment(credentials, async () => {
    const valid = { id: 'price-small', active: true, currency: 'usd', type: 'one_time', recurring: null, billing_scheme: 'per_unit', unit_amount: 499, custom_unit_amount: null };
    let price = valid, created = 0;
    class Stripe {
      prices = { retrieve: async id => { assert.equal(id, 'price-small'); return price; } };
      checkout = { sessions: { create: async options => { created++; assert.equal(options.mode, 'payment'); assert.equal(options.line_items[0].quantity, 1); assert.equal(options.metadata.organizationId, 'org'); return { url: 'https://checkout.stripe.com/test' }; } } };
    }
    const api = load('app/api/billing/topup/route.ts', {
      stripe: Stripe, 'next/server': json,
      '@/lib/auth/context': { tenantContext: async () => ({ organizationId: 'org', role: 'owner' }) },
      '@/lib/billing/access': { canManageBilling: () => true, billingBaseUrl: () => 'https://rumi.test' },
    });
    for (const bad of [{ active: false }, { currency: 'eur' }, { type: 'recurring', recurring: { interval: 'month' } }, { billing_scheme: 'tiered' }, { unit_amount: null }, { unit_amount: 0 }, { unit_amount: -1 }, { unit_amount: 1.5 }, { custom_unit_amount: { enabled: true } }]) {
      price = { ...valid, ...bad }; assert.equal((await api.POST(request({ pack: 'small' }))).status, 503, JSON.stringify(bad));
    }
    assert.equal(created, 0);
    price = valid;
    assert.equal((await api.POST(request({ pack: 'small' }))).status, 200);
    assert.equal(created, 1);
  });
});

function webhookFixture() {
  let event = { id: 'evt-paid', type: 'invoice.paid', data: { object: { id: 'in-paid', parent: { subscription_details: { subscription: 'sub' } } } } };
  let signatureValid = true, failRetrieve = false, invoiceReads = 0, applied = [], processed = false;
  class Stripe {
    constructor(_key, options) { assert.equal(options.apiVersion, '2025-02-24.acacia'); }
    webhooks = { constructEvent: () => { if (!signatureValid) throw new Error('invalid'); return event; } };
    invoices = { retrieve: async id => { invoiceReads++; if (failRetrieve) throw new Error('temporary provider failure'); assert.equal(id, 'in-paid'); return { id, subscription: 'sub', billing_reason: 'subscription_cycle', lines: { data: [{ type: 'subscription', proration: false, price: { id: 'price-intro' } }] } }; } };
    subscriptions = { retrieve: async id => ({ id, customer: 'cus', metadata: { organizationId: 'org' }, items: { data: [{ price: { id: 'price-intro' } }] }, status: 'active' }) };
    checkout = { sessions: { listLineItems: async () => ({ data: [{ price: { id: 'price-small' }, quantity: 1 }] }) } };
  }
  const api = load('app/api/billing/webhook/route.ts', {
    stripe: Stripe, 'next/server': json,
    '@/lib/prisma': { prisma: { billingEvent: { findUnique: async () => ({ processed }) }, subscription: { findUnique: async () => ({ organizationId: 'org', stripeCustomerId: 'cus' }) }, $transaction: fn => fn({}) } },
    '@/lib/billing/packages': { planFromPrice: id => id === 'price-intro' ? 'starter' : null },
    '@/lib/billing/events': { applyBillingEvent: async (_tx, _event, action) => { applied.push(action); processed = true; return { duplicate: false }; } },
    '@/lib/billing/plans': { TOPUPS: { small: { credits: 250 } } },
  });
  const send = (signature = 'fixture-signature') => api.POST(new Request('https://rumi.test', { method: 'POST', headers: signature ? { 'stripe-signature': signature } : {}, body: '{}' }));
  return { send, applied, setEvent: value => { event = value; }, setSignature: value => { signatureValid = value; }, fail: value => { failRetrieve = value; }, reads: () => invoiceReads };
}

test('invalid/missing webhook signatures never apply billing events', async () => environment(credentials, async () => {
  const f = webhookFixture();
  assert.equal((await f.send('')).status, 400);
  f.setSignature(false); assert.equal((await f.send()).status, 400);
  assert.equal(f.applied.length, 0); assert.equal(f.reads(), 0);
}));

test('newer paid-invoice payloads retrieve the pinned SDK shape and failures remain retryable', async () => environment(credentials, async () => {
  const f = webhookFixture(); f.fail(true);
  assert.equal((await f.send()).status, 500); assert.equal(f.applied.length, 0);
  f.fail(false); assert.equal((await f.send()).status, 200);
  assert.equal(f.applied[0].grant.reference, 'invoice:in-paid'); assert.equal(f.applied[0].grant.plan, 'starter');
  assert.equal(f.reads(), 2);
  assert.equal((await f.send()).status, 200); assert.equal(f.reads(), 2); assert.equal(f.applied.length, 1);
}));

test('unpaid and failed asynchronous checkout events never grant top-up credits', async () => environment(credentials, async () => {
  for (const type of ['checkout.session.completed', 'checkout.session.async_payment_failed']) {
    const f = webhookFixture(); f.setEvent({ id: type, type, data: { object: { id: 'cs-test', mode: 'payment', payment_status: 'unpaid', metadata: { organizationId: 'org', pack: 'small' } } } });
    assert.equal((await f.send()).status, 200); assert.equal(f.applied[0], null);
  }
}));
