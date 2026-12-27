const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/legacy-access-load.cjs');

function fixture(kind = 'weeklyPackId') {
  const clone = value => JSON.parse(JSON.stringify(value));
  const slots = Array.from({ length: 7 }, (_, index) => ({ planKey: `slot-${index}`, day: index + 1, type: 'post', platforms: ['facebook'] }));
  const job = { id: 'original-job', organizationId: 'org-a', type: 'CREATE_EVERYTHING', status: 'queued', attempts: 0,
    payload: { campaignId: 'campaign-a', [kind]: 'original-pack', brief: 'A mindful week', goal: 'education', days: 7,
      photoSource: 'ai', contentPlan: slots }, result: { trace: 'keep-this' } };
  const items = [], images = [], events = [];
  let copyCalls = 0, plannerCalls = 0, failPlanner = false, failTransaction = false;
  const pack = { title: 'Original purchased copy', posts: slots.map(slot => ({ ...slot, headline: slot.planKey,
    caption: `Original caption ${slot.day}`, visualDirection: `Original scene ${slot.day}` })), stories: [], reel: {} };
  const artPlan = { days: slots.map(slot => ({ day: slot.day, fluxPrompt: `Art ${slot.day}`, headline: 'CALM MOMENT',
    subheadline: 'Make time for your next calm moment', badgeText: 'LEARN MORE' })) };
  function update({ where, data }) {
    assert.equal(where.id, job.id);
    if (data.result) { events.push('checkpoint'); job.result = clone(data.result); }
    for (const [key, value] of Object.entries(data)) if (key !== 'result') job[key] = clone(value);
    return clone(job);
  }
  const tx = {
    contentItem: { count: async () => items.length, deleteMany: async () => { items.length = 0; }, create: async ({ data }) => {
      const item = { id: `item-${items.length}`, ...clone(data) }; items.push(item); return item;
    } },
    job: { create: async ({ data }) => { images.push(clone(data)); return data; }, updateMany: async () => ({ count: 1 }), update: async query => update(query) },
    campaign: { update: async () => ({}) },
  };
  const prisma = {
    job: { findFirst: async ({ where }) => where.organizationId === job.organizationId && (!where.id || where.id === job.id) ? clone(job) : null,
      updateMany: async ({ where, data }) => { if (where.organizationId !== job.organizationId || where.id !== job.id || where.status !== job.status) return { count: 0 };
        job.status = data.status; job.attempts += data.attempts.increment; return { count: 1 }; }, update: async query => update(query) },
    campaign: { findUnique: async ({ where }) => {
      assert.equal(where.id, 'campaign-a'); assert.equal(where.brand.organizationId, 'org-a');
      return { id: 'campaign-a', brandId: 'brand-a', brand: { id: 'brand-a', name: 'Master Mind', logoUrl: 'saved-logo', industry: 'Hypnosis', description: 'Person-centered support' } };
    } },
    $transaction: async callback => { events.push('transaction'); if (failTransaction) throw Error('Database interruption after art planning'); return callback(tx); },
    subscription: new Proxy({}, { get() { throw Error('Worker must never debit subscription credits'); } }),
    creditLedger: new Proxy({}, { get() { throw Error('Worker must never debit credits twice'); } }),
  };
  const deps = {
    'next/server': { NextResponse: Response }, '@/lib/prisma': { prisma },
    '@/lib/weekly/queue': { claimWeeklyJob: async (organizationId, id) => {
      assert.equal(organizationId, job.organizationId); assert.equal(id, job.id);
      if (job.status !== 'queued' || job.attempts >= 3) return false;
      job.status = 'running'; job.attempts++; return true;
    } },
    '@/lib/ai/campaign': { generateCampaign: async () => { copyCalls++; events.push('copy'); return clone(pack); } },
    '@/lib/ai/campaign-planner': { planSevenDayCampaign: async () => {
      plannerCalls++; events.push('planner');
      assert.equal(job.result.generatedPack?.title, pack.title, 'Copy must be durably saved before art planning');
      if (failPlanner) throw Error('Art planner rejected the response'); return clone(artPlan);
    } },
    '@/lib/ai/image-provider': { ImageRejectedError: class extends Error {}, generateImage: async () => { throw Error('No external image request expected'); } },
    '@/lib/ai/visual-history': { recentBrandConcepts: async () => [] },
    '@/lib/ai/visual-plan': { businessVisualMode: () => 'service', buildVisualConcept: () => ({ subjectCategory: 'human' }), recentVisualConcept: value => value },
    '@/lib/render/showcase': { automaticShowcaseStyle: () => 'modern' },
    '@/lib/weekly/scene-photos': {}, '@/lib/weekly/website-logo': {}, '@/lib/reels/reviewed-scene-photo': {},
    '@/lib/creative/save-revision': {}, '@/lib/campaign/setup-photos': {}, '@/lib/campaign/photo-matching': {},
    '@/lib/render/svg': {}, '@/lib/render/raster': {}, '@/lib/render/picture-recipe': {}, '@/lib/ai/visual-director': {},
  };
  const api = load('app/api/jobs/run/route.ts', deps);
  const request = organizationId => new Request('https://rumi.test/api/jobs/run', { method: 'POST', headers: { 'x-worker-secret': process.env.WORKER_SECRET },
    body: JSON.stringify({ jobId: job.id, organizationId: organizationId || job.organizationId, exact: true }) });
  return { job, items, images, events, api, request, calls: () => ({ copyCalls, plannerCalls }),
    failPlanner: value => failPlanner = value, failTransaction: value => failTransaction = value,
    retry: () => { job.status = 'queued'; job.error = null; } };
}

for (const kind of ['weeklyPackId', 'extraCreationId']) test(`${kind} keeps paid copy when art planning fails and resumes without a second copy or credit charge`, async () => {
  process.env.WORKER_SECRET = 'mock-worker';
  const f = fixture(kind); f.failPlanner(true);
  assert.equal((await f.api.POST(f.request())).status, 500);
  assert.equal(f.job.status, 'failed'); assert.equal(f.items.length, 0); assert.equal(f.images.length, 0);
  assert.equal(f.job.result.generatedPack.title, 'Original purchased copy'); assert.equal(f.job.result.trace, 'keep-this');
  assert.deepEqual(f.events, ['copy', 'checkpoint', 'planner']);
  f.failPlanner(false); f.retry();
  assert.equal((await f.api.POST(f.request())).status, 200);
  assert.deepEqual(f.calls(), { copyCalls: 1, plannerCalls: 2 });
  assert.equal(f.items.length, 7); assert.equal(f.images.length, 7);
  assert.ok(f.items.every(item => item.status === 'draft' && item.campaignId === 'campaign-a'));
  assert.equal(f.job.payload[kind], 'original-pack'); assert.equal(f.job.id, 'original-job');
  assert.equal((await f.api.POST(f.request())).status, 200);
  assert.equal(f.items.length, 7, 'Completed exact dispatch cannot create duplicate drafts');
});

test('saved art plan and copy survive a later transaction failure without buying either again', async () => {
  process.env.WORKER_SECRET = 'mock-worker';
  const f = fixture(); f.failTransaction(true);
  assert.equal((await f.api.POST(f.request())).status, 500);
  assert.equal(f.job.result.artPlan.days.length, 7); assert.equal(f.items.length, 0);
  f.failTransaction(false); f.retry();
  assert.equal((await f.api.POST(f.request())).status, 200);
  assert.deepEqual(f.calls(), { copyCalls: 1, plannerCalls: 1 });
  assert.equal(f.items.length, 7); assert.equal(f.images.length, 7);
});

test('foreign tenant cannot resume or read an existing generation checkpoint', async () => {
  process.env.WORKER_SECRET = 'mock-worker'; const f = fixture();
  assert.equal((await f.api.POST(f.request('other-organization'))).status, 404);
  assert.deepEqual(f.calls(), { copyCalls: 0, plannerCalls: 0 }); assert.equal(f.job.attempts, 0);
});
