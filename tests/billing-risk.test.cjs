const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/weekly-load.cjs');

function fixture(options = {}) {
  const reads = [];
  const remote = { id: 'sub_current', customer: 'cus_current', metadata: { organizationId: 'metadata_org' }, status: 'active', items: { data: [{ quantity: 1, price: { id: 'price_intro' } }] }, ...options.remote };
  const local = { organizationId: 'org', stripeCustomerId: 'cus_current', stripeSubscriptionId: 'sub_current', ...options.local };
  const prisma = {
    subscription: {
      findMany: async q => {
        if (q.where.stripeSubscriptionId) { reads.push(['subscription-id', q.where]); return options.exactMatches || (options.noSubscriptionMatch ? [] : [local]); }
        reads.push(['customer-id', q.where]); return options.customerMatches || [];
      },
      findUnique: async q => { reads.push(['organization', q.where]); return options.noLocal ? null : local; },
    },
    creditGrant: { findMany: async q => { reads.push(['grant', q.where]); return options.grants || []; } },
    creditLedger: { findMany: async q => { reads.push(['ledger', q.where]); return options.ledgers || []; } },
  };
  const stripe = {
    subscriptions: { retrieve: async id => { reads.push(['remote-subscription', id]); if (options.remoteFailure) throw Error('temporary provider error'); return remote; } },
    invoices: { retrieve: async id => { reads.push(['invoice', id]); return { id, customer: 'cus_current', subscription: 'sub_current', billing_reason: 'subscription_cycle', lines: { data: [{ type: 'subscription', proration: false, price: { id: 'price_intro' } }] }, ...options.invoice }; } },
    charges: { retrieve: async id => { reads.push(['charge', id]); return { id, customer: 'cus_current', invoice: 'in_paid', payment_intent: 'pi_paid', ...options.charge }; } },
    paymentIntents: { retrieve: async id => { reads.push(['payment', id]); return { id, latest_charge: 'ch_paid' }; } },
    checkout: { sessions: { list: async q => { reads.push(['checkout', q]); return options.checkouts || { data: [], has_more: false }; } } },
  };
  const api = load('lib/billing/stripe-actions.ts', {
    '@/lib/prisma': { prisma },
    '@/lib/billing/packages': { planFromPrice: id => id === 'price_intro' ? 'starter' : null },
    // Relative imports use the same module loader, so use the absolute file key below.
  });
  return { api, stripe, reads, remote, local };
}

function withPrice(run) {
  const old = process.env.STRIPE_STARTER_PRICE_ID; process.env.STRIPE_STARTER_PRICE_ID = 'price_intro';
  return Promise.resolve().then(run).finally(() => { if (old === undefined) delete process.env.STRIPE_STARTER_PRICE_ID; else process.env.STRIPE_STARTER_PRICE_ID = old; });
}

test('subscription ownership uses stored Stripe IDs before conflicting metadata', async () => withPrice(async () => {
  const f = fixture(); const action = await f.api.subscriptionAction(f.stripe, 'sub_current');
  assert.equal(action.organizationId, 'org'); assert.equal(action.plan, 'starter');
  assert.equal(f.reads.some(([kind]) => kind === 'organization'), false);
}));

test('first-subscription metadata fallback requires the already-linked customer, and ambiguity fails closed', async () => withPrice(async () => {
  const f = fixture({ noSubscriptionMatch: true });
  assert.equal((await f.api.subscriptionAction(f.stripe, 'sub_current')).organizationId, 'org');
  assert.ok(f.reads.find(([kind]) => kind === 'customer-id'));
  const bad = fixture({ noSubscriptionMatch: true, local: { stripeCustomerId: 'cus_other' } });
  await assert.rejects(bad.api.subscriptionAction(bad.stripe, 'sub_current'), /Unknown billing workspace/);
  const ambiguous = fixture({ noSubscriptionMatch: true, customerMatches: [{ organizationId: 'one' }, { organizationId: 'two' }] });
  await assert.rejects(ambiguous.api.subscriptionAction(ambiguous.stripe, 'sub_current'), /Ambiguous/);
  const duplicate = fixture({ exactMatches: [{ organizationId: 'one' }, { organizationId: 'two' }] });
  await assert.rejects(duplicate.api.subscriptionAction(duplicate.stripe, 'sub_current'), /Ambiguous billing subscription/);
}));

test('failed invoice syncs the current recovered state, creates review, and never grants credits', async () => withPrice(async () => {
  const f = fixture(); const action = await f.api.invoiceAction(f.stripe, 'in_failed', false);
  assert.equal(action.status, 'active'); assert.equal(action.grant, undefined);
  assert.equal(action.reviews[0].kind, 'payment_failed'); assert.equal(action.reviews[0].invoiceId, 'in_failed');
  f.remote.status = 'past_due';
  assert.equal((await f.api.invoiceAction(f.stripe, 'in_failed', false)).status, 'past_due');
}));

test('unknown and multi-price subscriptions block paid generation and remain retryable', async () => withPrice(async () => {
  for (const prices of [[{ price: { id: 'unconfigured' } }], [{ quantity: 1, price: { id: 'price_intro' } }, { price: { id: 'extra' } }]]) {
    const f = fixture({ remote: { items: { data: prices } } });
    const action = await f.api.invoiceAction(f.stripe, 'in_paid', true);
    assert.equal(action.status, 'billing_review'); assert.equal(action.retryable, true); assert.equal(action.grant, undefined);
    assert.equal(action.reviews[0].kind, 'unsupported_subscription');
    const catalog = load('lib/billing/packages.ts');
    assert.equal(catalog.checkWeeklyAllowance(catalog.weeklyPackageSpec('starter', action.status), { postsThisWeek: 0, trialPacksUsed: 0 }).allowed, false);
  }
}));

test('ended historical subscriptions stay ended even if their old price is no longer configured', async () => withPrice(async () => {
  const f = fixture({ remote: { status: 'canceled', items: { data: [{ price: { id: 'old_price' } }] } } });
  const action = await f.api.subscriptionAction(f.stripe, 'sub_old');
  assert.equal(action.status, 'canceled'); assert.equal(action.retryable, undefined);
}));

test('flat-plan subscription quantities other than one require review instead of granting incorrect entitlements', async () => withPrice(async () => {
  for (const quantity of [undefined, 0, 2]) {
    const f = fixture({ remote: { items: { data: [{ price: { id: 'price_intro' }, quantity }] } } });
    const action = await f.api.invoiceAction(f.stripe, 'in_paid', true);
    assert.equal(action.status, 'billing_review'); assert.equal(action.retryable, true); assert.equal(action.grant, undefined);
  }
}));

test('billing review jobs cannot be selected by the ordinary weekly generation dispatcher', () => {
  const { weeklyJobTypes } = load('lib/weekly/preparation.ts');
  const { BILLING_REVIEW_TYPE } = load('lib/billing/review.ts');
  assert.equal(weeklyJobTypes.includes(BILLING_REVIEW_TYPE), false);
});

test('refund, dispute and fraud warning resolve the pinned charge/invoice graph and preserve balances', async () => withPrice(async () => {
  for (const [type, kind] of [['charge.refunded', 'refund'], ['charge.dispute.created', 'dispute'], ['radar.early_fraud_warning.created', 'fraud_warning']]) {
    const f = fixture(); const action = await f.api.riskAction(f.stripe, type, { id: type === 'charge.refunded' ? 'ch_paid' : 'signal', charge: 'ch_paid' });
    assert.equal(action.organizationId, 'org'); assert.equal(action.reviews[0].kind, kind);
    assert.equal(action.reviews[0].invoiceId, 'in_paid'); assert.equal(action.reviews[0].subscriptionId, 'sub_current');
    assert.equal(action.grant, undefined);
    assert.ok(f.reads.some(([kind]) => kind === 'charge')); assert.ok(f.reads.some(([kind]) => kind === 'invoice'));
  }
}));

test('risk events cannot attach a foreign customer charge or invoice to a local workspace', async () => withPrice(async () => {
  for (const options of [{ charge: { customer: 'cus_foreign' } }, { invoice: { customer: 'cus_foreign' } }]) {
    const f = fixture(options);
    await assert.rejects(f.api.riskAction(f.stripe, 'charge.refunded', { id: 'ch_paid' }), /customer mismatch/);
  }
}));

test('risk graph retrieval failures propagate for Stripe retry rather than silently acknowledging', async () => withPrice(async () => {
  const f = fixture({ remoteFailure: true });
  await assert.rejects(f.api.riskAction(f.stripe, 'charge.dispute.created', { id: 'dp_one', payment_intent: 'pi_paid' }), /temporary/);
  assert.ok(f.reads.some(([kind]) => kind === 'payment'));
}));

test('top-up risk uses the recorded Checkout purchase before metadata and never mutates a plan', async () => withPrice(async () => {
  const f = fixture({ charge: { invoice: null, customer: null }, grants: [{ organizationId: 'recorded_org' }], checkouts: { data: [{ id: 'cs_one', mode: 'payment', payment_status: 'paid', client_reference_id: 'foreign', metadata: { organizationId: 'foreign' } }], has_more: false } });
  f.local.organizationId = 'recorded_org';
  const action = await f.api.riskAction(f.stripe, 'charge.refunded', { id: 'ch_paid' });
  assert.equal(action.organizationId, 'recorded_org'); assert.equal(action.subscriptionId, undefined); assert.equal(action.status, undefined); assert.equal(action.grant, undefined);
  assert.equal(f.reads.find(([kind]) => kind === 'organization')[1].organizationId, 'recorded_org');
}));

test('unrelated non-invoiced payments without an app purchase are ignored', async () => withPrice(async () => {
  const f = fixture({ charge: { invoice: null } });
  assert.equal(await f.api.riskAction(f.stripe, 'charge.refunded', { id: 'ch_paid' }), null);
}));

test('risk review metadata strips unrecognized fields and dashboard links cannot change origin', () => {
  const api = load('lib/billing/review.ts');
  const parsed = api.readBillingReview({ kind: 'refund', stripeEventId: 'evt_one', eventType: 'charge.refunded', livemode: false, paymentIntentId: 'pi_one', customerEmail: 'private@example.com', token: 'not-retained' });
  assert.equal(parsed.customerEmail, undefined); assert.equal(parsed.token, undefined);
  assert.equal(api.stripeReviewUrl(parsed), 'https://dashboard.stripe.com/test/payments/pi_one');
  assert.equal(api.stripeReviewUrl({ ...parsed, paymentIntentId: 'https://evil.test' }), null);
  assert.equal(api.readBillingReview({ kind: 'unknown' }), null);
});
