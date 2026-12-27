const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/weekly-load.cjs');
const startsAt = 1800000000, endsAt = startsAt + 5 * 86400;
const credentials = { STRIPE_STARTER_PRICE_ID: 'price_intro_current', STRIPE_CREATOR_PRICE_ID: 'price_growth_current', STRIPE_SECRET_KEY: 'sk_test_historicalFixture', STRIPE_BILLING_MODE: 'test', VERCEL_ENV: 'preview' };
async function environment(run) {
  const old = Object.fromEntries(Object.keys(credentials).map(key => [key, process.env[key]]));
  Object.assign(process.env, credentials);
  try { return await run(); } finally { for (const [key, value] of Object.entries(old)) if (value === undefined) delete process.env[key]; else process.env[key] = value; }
}
function fixture(options = {}) {
  const cache = new Map(), initialMocks = { '@/lib/prisma': { prisma: {} } };
  const core = load('lib/billing/trial.ts', initialMocks, cache);
  const eligibility = load('lib/billing/trial-eligibility.ts', initialMocks, cache);
  const packages = load('lib/billing/packages.ts');
  const metadata = { trial_program: 'five_day_daily_v1', organizationId: 'owned-org', plan: 'starter', trial_user: 'owner', trial_attempt: '12345678-1234-4234-8234-123456789abc', trial_terms: 'five-day-daily-card-v1' };
  const price = { id: 'price_intro_accepted_old', livemode: false, active: false, currency: 'usd', unit_amount: 1900, type: 'recurring', billing_scheme: 'per_unit', recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' } };
  const remote = { id: 'sub_trial', customer: 'cus_owned', status: 'active', livemode: false, metadata: structuredClone(metadata), trial_start: startsAt, trial_end: endsAt, items: { data: [{ price, quantity: 1 }], has_more: false } };
  const receipt = { version: 1, attemptId: metadata.trial_attempt, plan: 'starter', customerId: 'cus_owned', ownerUserId: 'owner', acceptedBy: 'owner', acceptedAt: new Date(startsAt * 1000).toISOString(), termsVersion: metadata.trial_terms, acceptedMonthlyAmountCents: 1900, livemode: false, sessionId: 'cs_owned', params: { mode: 'subscription', customer: 'cus_owned', client_reference_id: 'owned-org', metadata: structuredClone(metadata), subscription_data: { metadata: structuredClone(metadata), trial_period_days: 5 }, payment_method_collection: 'always', line_items: [{ price: price.id, quantity: 1 }] } };
  const receiptRow = { id: eligibility.trialCheckoutId('owned-org'), organizationId: 'owned-org', type: 'TRIAL_CHECKOUT_PENDING', status: 'activated', payload: receipt };
  const trialRow = { id: core.trialRecordId('owned-org'), organizationId: 'owned-org', type: 'TRIAL_ACCESS', status: 'active', payload: { version: 2, days: 5, userId: 'owner', state: 'active', subscriptionId: 'sub_trial', plan: 'starter', startsAt: new Date(startsAt * 1000).toISOString(), expiresAt: new Date(endsAt * 1000).toISOString(), claims: [] } };
  const state = { sub: { organizationId: 'owned-org', stripeCustomerId: 'cus_owned', stripeSubscriptionId: 'sub_trial', plan: 'starter', status: 'trialing', credits: 100 }, jobs: [receiptRow, trialRow], events: new Map(), grants: [], ledger: [], reads: 0, receiptReads: 0 };
  const match = (row, where) => Object.entries(where).every(([key, value]) => value && typeof value === 'object' ? value.in ? value.in.includes(row[key]) : value.gt !== undefined ? row[key] > value.gt : false : row[key] === value);
  const tx = { $queryRaw: async () => [], subscription: {
    findMany: async ({ where }) => match(state.sub, where) ? [state.sub] : [], findUnique: async ({ where }) => match(state.sub, where) ? state.sub : null, findUniqueOrThrow: async () => state.sub,
    update: async ({ data }) => { if (data.credits) state.sub.credits += data.credits.increment; const { credits, ...rest } = data; for (const [key, value] of Object.entries(rest)) if (value !== undefined) state.sub[key] = value; return state.sub; },
  }, job: {
    findFirst: async ({ where }) => { if (where.type === 'TRIAL_CHECKOUT_PENDING') state.receiptReads++; return state.jobs.find(row => match(row, where)) || null; },
    findUnique: async ({ where }) => state.jobs.find(row => match(row, where)) || null,
    update: async ({ where, data }) => { const row = state.jobs.find(row => match(row, where)); Object.assign(row, data); return row; },
  }, billingEvent: {
    upsert: async ({ where, create }) => { if (!state.events.has(where.stripeEventId)) state.events.set(where.stripeEventId, { ...create, processed: false }); return state.events.get(where.stripeEventId); },
    findUniqueOrThrow: async ({ where }) => state.events.get(where.stripeEventId), update: async ({ where, data }) => Object.assign(state.events.get(where.stripeEventId), data),
  }, creditGrant: { findFirst: async ({ where }) => state.grants.find(row => match(row, where)), create: async ({ data }) => { state.grants.push(data); return data; } },
  creditLedger: { findFirst: async ({ where }) => state.ledger.find(row => match(row, where)), create: async ({ data }) => { state.ledger.push(data); return data; } }, auditLog: { create: async () => {} } };
  const mocks = { '@/lib/prisma': { prisma: tx }, '@/lib/billing/packages': { ...packages, PACKAGE_CATALOG: { ...packages.PACKAGE_CATALOG, starter: { ...packages.PACKAGE_CATALOG.starter, priceUsd: options.currentCatalogPrice || 19 } } } };
  const api = load('lib/billing/stripe-actions.ts', mocks);
  const events = load('lib/billing/events.ts', mocks);
  const invoice = { id: 'in_trial', subscription: 'sub_trial', customer: 'cus_owned', billing_reason: 'subscription_create', created: startsAt, amount_paid: 0, amount_due: 0, lines: { has_more: false, data: [{ type: 'subscription', proration: false, quantity: 1, price: { id: price.id }, period: { start: startsAt, end: endsAt } }] } };
  const stripe = { subscriptions: { retrieve: async id => { assert.equal(id, remote.id); state.reads++; return remote; } }, invoices: { retrieve: async () => invoice } };
  const paidInvoice = () => { invoice.id = 'in_first_paid'; invoice.billing_reason = 'subscription_cycle'; invoice.created = endsAt; invoice.amount_paid = 1900; invoice.amount_due = 1900; invoice.lines.data[0].period = { start: endsAt, end: endsAt + 30 * 86400 }; };
  return { api, events, stripe, state, tx, remote, receipt, receiptRow, trialRow, invoice, paidInvoice, core };
}

test('an owned accepted trial price survives environment rotation and catalog repricing without a billing-review downgrade', async () => environment(async () => {
  const f = fixture({ currentCatalogPrice: 29 });
  const action = await f.api.subscriptionAction(f.stripe, 'sub_trial');
  assert.equal(action.status, 'active'); assert.equal(action.plan, 'starter'); assert.equal(action.retryable, undefined); assert.equal(action.reviews, undefined); assert.equal(f.state.receiptReads, 1);
  assert.equal(f.remote.items.data[0].price.active, false, 'An archived price may still define an existing subscription contract');
}));

test('a delayed initial invoice for the accepted old trial price never grants monthly credits', async () => environment(async () => {
  const f = fixture(), action = await f.api.invoiceAction(f.stripe, 'in_trial', true);
  assert.equal(action.plan, 'starter'); assert.equal(action.trialInvoice, true); assert.equal(action.grant, undefined); assert.equal(action.paidInvoiceId, undefined); assert.equal(action.retryable, undefined); assert.equal(f.state.reads, 1);
}));

test('first paid old-price invoice maps and converts once even when multiple event IDs deliver it', async () => environment(async () => {
  const f = fixture(); f.paidInvoice();
  const action = await f.api.invoiceAction(f.stripe, 'in_first_paid', true);
  assert.equal(action.grant.plan, 'starter'); assert.equal(action.paidInvoiceId, 'in_first_paid'); assert.equal(f.state.reads, 1);
  for (const id of ['evt_paid_one', 'evt_paid_two', 'evt_paid_one']) await f.events.applyBillingEvent(f.tx, { id, type: 'invoice.paid' }, action);
  assert.equal(f.state.sub.credits, 250); assert.equal(f.state.grants.length, 1); assert.equal(f.state.ledger.length, 1); assert.equal(f.trialRow.payload.state, 'converted'); assert.equal(f.trialRow.payload.convertedInvoiceId, 'in_first_paid');
}));

test('historical invoice fallback requires its actual recurring line to match the accepted subscription price and unit quantity', async () => environment(async () => {
  for (const change of [f => { f.invoice.lines.data[0].price.id = 'price_growth_current'; }, f => { f.invoice.lines.data[0].quantity = 2; }, f => { delete f.invoice.lines.data[0].quantity; }, f => { f.invoice.lines.has_more = true; }]) {
    const f = fixture(); f.paidInvoice(); change(f);
    await assert.rejects(f.api.invoiceAction(f.stripe, f.invoice.id, true), /does not match the accepted trial subscription price/);
    assert.equal(f.state.grants.length, 0);
  }
  const newer = fixture(); newer.paidInvoice(); const old = newer.invoice.lines.data[0]; newer.invoice.lines.data = [{ quantity: 1, parent: { subscription_item_details: { proration: false } }, pricing: { price_details: { price: old.price.id } }, period: old.period }];
  assert.equal((await newer.api.invoiceAction(newer.stripe, newer.invoice.id, true)).grant.plan, 'starter');
}));

test('foreign or tampered durable contracts cannot map an unconfigured price', async () => environment(async () => {
  const changes = [
    f => { f.remote.metadata.organizationId = 'other-org'; }, f => { f.remote.metadata.trial_attempt = 'different'; }, f => { f.remote.metadata.trial_user = 'another-user'; }, f => { f.remote.metadata.trial_terms = 'other-terms'; },
    f => { f.receiptRow.organizationId = 'other-org'; }, f => { f.receiptRow.type = 'OTHER'; }, f => { f.receiptRow.id = 'arbitrary'; }, f => { f.receipt.customerId = 'cus_foreign'; }, f => { f.receipt.plan = 'business'; }, f => { f.receipt.ownerUserId = 'another-user'; }, f => { f.receipt.acceptedBy = {}; }, f => { f.receipt.attemptId = '-'.repeat(36); }, f => { f.receipt.acceptedMonthlyAmountCents = 1901; }, f => { f.receipt.acceptedMonthlyAmountCents = 0; },
    f => { f.receipt.params.line_items[0].price = 'price_foreign'; }, f => { f.receipt.params.line_items[0].quantity = 2; }, f => { f.receipt.params.metadata.trial_attempt = 'tampered'; }, f => { f.receipt.params.subscription_data.metadata.organizationId = 'other-org'; },
    f => { f.remote.items.data[0].quantity = 2; }, f => { f.remote.items.has_more = true; }, f => { f.remote.items.data[0].price.currency = 'eur'; }, f => { f.remote.items.data[0].price.recurring.usage_type = 'metered'; }, f => { f.remote.items.data[0].price.recurring.interval = 'year'; }, f => { f.remote.items.data[0].price.unit_amount = 1800; }, f => { f.remote.items.data[0].price.transform_quantity = { divide_by: 10, round: 'up' }; }, f => { f.remote.livemode = true; }, f => { f.remote.trial_end++; }, f => { f.remote.trial_start = -1; f.remote.trial_end = 5 * 86400 - 1; },
  ];
  for (const change of changes) { const f = fixture(); change(f); const action = await f.api.subscriptionAction(f.stripe, 'sub_trial'); assert.equal(action.status, 'billing_review', change.toString()); assert.equal(action.retryable, true); assert.equal(action.plan, undefined); assert.equal(action.grant, undefined); }
}));

test('the historical mapping is not available to ordinary subscriptions, and configured prices retain their existing path', async () => environment(async () => {
  const ordinary = fixture(); delete ordinary.remote.metadata.trial_program;
  assert.equal((await ordinary.api.subscriptionAction(ordinary.stripe, 'sub_trial')).status, 'billing_review'); assert.equal(ordinary.state.receiptReads, 0);
  const current = fixture(); current.remote.items.data[0].price.id = 'price_intro_current'; current.remote.metadata = {};
  const action = await current.api.subscriptionAction(current.stripe, 'sub_trial'); assert.equal(action.plan, 'starter'); assert.equal(action.status, 'active'); assert.equal(current.state.receiptReads, 0);
  const older = fixture(); delete older.receipt.acceptedMonthlyAmountCents;
  assert.equal((await older.api.subscriptionAction(older.stripe, 'sub_trial')).plan, 'starter');
}));
