const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/legacy-access-load.cjs');
const json = (body, init) => new Response(JSON.stringify(body), init);
function fixture(options = {}) {
  const job = { id: 'review', organizationId: 'org', type: 'BILLING_REVIEW', status: 'pending' }, audits = [];
  let writes = 0;
  const tx = {
    job: {
      findFirst: async ({ where }) => where.id === job.id && where.organizationId === job.organizationId && where.type === job.type ? job : null,
      updateMany: async ({ where, data }) => { if (job.status !== where.status) return { count: 0 }; Object.assign(job, data); writes++; return { count: 1 }; },
    },
    auditLog: { create: async ({ data }) => audits.push(data) },
  };
  const api = load('app/api/admin/billing/reviews/[id]/complete/route.ts', {
    'next/server': { NextResponse: { json, redirect: (url, status) => new Response(null, { status, headers: { location: String(url) } }) } },
    '@/lib/admin/context': { superAdminContext: async () => { if (options.denied) throw Error('FORBIDDEN'); return { id: 'admin' }; } },
    '@/lib/prisma': { prisma: { $transaction: async fn => fn(tx) } },
    '@/lib/http/errors': { apiError: e => json({ error: e.message }, { status: 403 }) },
  });
  const send = (values = {}, origin = 'https://rumi.test') => api.POST(new Request('https://rumi.test/api/admin/billing/reviews/review/complete', { method: 'POST', headers: { origin }, body: new URLSearchParams({ organizationId: 'org', reviewedInStripe: 'yes', note: 'Reviewed in Stripe; customer will update payment method.', ...values }) }), { params: Promise.resolve({ id: 'review' }) });
  return { send, job, audits, writes: () => writes };
}
test('only a super administrator can acknowledge billing reviews', async () => {
  const f = fixture({ denied: true }); assert.equal((await f.send()).status, 403); assert.equal(f.writes(), 0);
});
test('cross-origin and cross-organization review acknowledgements cannot write', async () => {
  const f = fixture();
  assert.equal((await f.send({}, 'https://evil.test')).status, 403);
  assert.equal((await f.send({ organizationId: 'another-org' })).status, 404);
  assert.equal(f.writes(), 0); assert.equal(f.audits.length, 0);
});
test('a billing review requires an explicit confirmation and resolution note', async () => {
  const f = fixture();
  assert.equal((await f.send({ reviewedInStripe: '' })).status, 400);
  assert.equal((await f.send({ note: '  ' })).status, 400);
  assert.equal((await f.send({ note: 'x'.repeat(2001) })).status, 400);
  assert.equal(f.writes(), 0);
});
test('review acknowledgement is repeatable and only changes its review state and audit trail', async () => {
  const f = fixture();
  assert.equal((await f.send()).status, 303); assert.equal(f.job.status, 'succeeded');
  assert.equal(f.job.result.reviewedBy, 'admin'); assert.match(f.job.result.note, /Reviewed in Stripe/);
  assert.equal((await f.send()).status, 303); assert.equal(f.writes(), 1); assert.equal(f.audits.length, 1);
  assert.equal(f.audits[0].organizationId, 'org'); assert.equal(f.audits[0].action, 'billing.review_completed');
});
test('customer generation history excludes internal billing review jobs before pagination', async () => {
  const jobs = [{ id: 'generation', type: 'GENERATE_IMAGE', status: 'queued', payload: { campaignId: 'campaign' } }, { id: 'internal', type: 'BILLING_REVIEW', status: 'pending', payload: { stripeEventId: 'evt_one' } }];
  const api = load('app/api/jobs/route.ts', {
    'next/server': { NextResponse: { json } },
    '@/lib/auth/context': { tenantContext: async () => ({ organizationId: 'org' }) },
    '@/lib/prisma': { prisma: { job: { findMany: async ({ where }) => { assert.equal(where.organizationId, 'org'); assert.ok(where.type.notIn.includes('BILLING_REVIEW')); assert.ok(where.type.notIn.includes('TRIAL_ACCESS')); return jobs.filter(job => !where.type.notIn.includes(job.type)); } } } },
  });
  const response = await api.GET(new Request('https://rumi.test/api/jobs'));
  const body = await response.json(); assert.equal(body.jobs.length, 1); assert.equal(body.jobs[0].id, 'generation');
});
