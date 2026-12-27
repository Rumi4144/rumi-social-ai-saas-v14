const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/weekly-load.cjs');
const policy = load('lib/billing/trial-eligibility.ts');
function fixture() {
  const rows = new Map();
  const tx = { $queryRaw: async () => [], job: {
    upsert: async ({ where, create, update }) => { const old = rows.get(where.id); const row = old ? { ...old, ...update } : create; rows.set(where.id, structuredClone(row)); return row; },
    findFirst: async ({ where }) => { const row = rows.get(where.id); return row && Object.entries(where).every(([key, value]) => row[key] === value) ? row : null; },
    findUniqueOrThrow: async ({ where }) => { const row = rows.get(where.id); if (!row) throw new Error('missing'); return row; },
  } };
  const atomic = async fn => { const old = structuredClone([...rows]); try { return await fn(tx); } catch (error) { rows.clear(); for (const [key, value] of old) rows.set(key, value); throw error; } };
  return { rows, tx, atomic };
}
const identity = { organizationId: 'org-a', userId: 'user-a', email: 'First.Last+rumi@googlemail.com', cardHash: policy.identityHash('verified-card'), subscriptionId: 'sub-a' };

test('trial email identity unifies common aliases', () => {
  assert.equal(policy.canonicalTrialEmail(identity.email), 'firstlast@gmail.com');
  assert.equal(policy.canonicalTrialEmail('Owner+other@Example.com'), 'owner+other@example.com');
  assert.throws(() => policy.canonicalTrialEmail('invalid'), { code: 'TRIAL_IDENTITY_INVALID' });
});

test('verified card cache hashes fingerprints and fails closed for missing, mismatched, detached and non-card methods', async () => {
  const f = fixture(), input = { methodId: 'pm_test_card', customerId: 'cus_test_owner', livemode: false };
  await assert.rejects(policy.readConfirmedTrialCard(f.tx, input), policy.TrialCardPendingError);
  await policy.rememberTrialCardInTransaction(f.tx, { ...input, fingerprint: 'private-fingerprint', methodType: 'card', eventId: 'evt-attach' });
  const hash = await policy.readConfirmedTrialCard(f.tx, input);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify([...f.rows]).includes('private-fingerprint'), false);
  await assert.rejects(policy.readConfirmedTrialCard(f.tx, { ...input, customerId: 'cus_other' }), { code: 'TRIAL_CARD_MISMATCH' });
  await assert.rejects(policy.readConfirmedTrialCard(f.tx, { ...input, livemode: true }), { code: 'TRIAL_CARD_MISMATCH' });
  f.rows.get(policy.trialCardId(input.methodId)).status = 'detached';
  await assert.rejects(policy.readConfirmedTrialCard(f.tx, input), policy.TrialCardPendingError);
  await policy.rememberTrialCardInTransaction(f.tx, { ...input, methodType: 'sepa_debit', eventId: 'evt-bank' });
  await assert.rejects(policy.readConfirmedTrialCard(f.tx, input), { code: 'TRIAL_CARD_REQUIRED' });
});

test('replayed activation reuses immutable identity claims; another user, mailbox alias or card cannot claim another trial', async () => {
  const f = fixture();
  await f.atomic(tx => policy.claimTrialIdentityInTransaction(tx, identity));
  assert.equal(f.rows.size, 3);
  const original = structuredClone([...f.rows]);
  await f.atomic(tx => policy.claimTrialIdentityInTransaction(tx, identity));
  assert.deepEqual([...f.rows], original);
  for (const [changes, code] of [
    [{ organizationId: 'org-b', subscriptionId: 'sub-b' }, 'TRIAL_USER_USED'],
    [{ organizationId: 'org-b', userId: 'user-b', subscriptionId: 'sub-b' }, 'TRIAL_EMAIL_USED'],
    [{ organizationId: 'org-b', userId: 'user-b', email: 'different@example.com', subscriptionId: 'sub-b' }, 'TRIAL_CARD_USED'],
  ]) {
    await assert.rejects(f.atomic(tx => policy.claimTrialIdentityInTransaction(tx, { ...identity, ...changes })), { code });
    assert.deepEqual([...f.rows], original, 'failed activation must roll back all new identity claims');
  }
});

test('invalid card confirmation cannot reserve user or email identity claims', async () => {
  const f = fixture();
  await assert.rejects(f.atomic(tx => policy.claimTrialIdentityInTransaction(tx, { ...identity, cardHash: 'unverified' })), { code: 'TRIAL_CARD_INVALID' });
  assert.equal(f.rows.size, 0);
});
