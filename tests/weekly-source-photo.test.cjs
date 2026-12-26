const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/weekly-load.cjs');

const { resolveWeeklySourcePhoto } = load('lib/weekly/source-photo.ts');
const { weeklyRetryReason, weeklyPhotoUnavailable, weeklyPhotoAction } = load('lib/weekly/recovery.ts');
const primary = { imageUrl: 'https://cdn.example.test/front.jpg', sourceUrl: 'https://shop.example.test/torres?variant=red', title: 'Torres' };
const alternate = { imageUrl: 'https://cdn.example.test/back.jpg', sourceUrl: primary.sourceUrl + '&utm_source=email', productName: primary.title };
const blocked = () => new Error('SOURCE_IMAGE_FETCH_FAILED_403');

test('an available weekly photo renders without looking up its gallery', async () => {
  const result = await resolveWeeklySourcePhoto(primary, () => assert.fail('gallery lookup unnecessary'), async () => 'jpeg');
  assert.equal(result.evidence.imageUrl, primary.imageUrl);
  assert.equal(result.jpeg, 'jpeg');
});

test('a blocked website photo uses a different verified view of the same variant', async () => {
  const calls = [];
  const result = await resolveWeeklySourcePhoto(primary, async () => [
    { ...alternate, imageUrl: primary.imageUrl },
    { ...alternate, imageUrl: 'https://cdn.example.test/blue.jpg', sourceUrl: 'https://shop.example.test/torres?variant=blue' },
    { ...alternate, imageUrl: 'https://cdn.example.test/another.jpg', productName: 'Another guitar' },
    alternate,
  ], async url => {
    calls.push(url);
    if (url === primary.imageUrl) throw blocked();
    return 'jpeg';
  });
  assert.deepEqual(calls, [primary.imageUrl, alternate.imageUrl]);
  assert.equal(result.evidence.imageUrl, alternate.imageUrl);
});

test('matching alternatives are bounded and exhausted photos need replacement', async () => {
  let calls = 0;
  await assert.rejects(resolveWeeklySourcePhoto(primary, async () => Array.from({ length: 6 }, (_, i) => ({
    ...alternate, imageUrl: `https://cdn.example.test/detail-${i}.jpg`,
  })), async () => { calls++; throw blocked(); }), { message: weeklyPhotoUnavailable });
  assert.equal(calls, 4);
  const job = { organizationId: 'business', id: 'image', type: 'GENERATE_IMAGE', status: 'failed', attempts: 1, payload: { sourceImageUrl: primary.imageUrl }, result: null };
  assert.equal(weeklyRetryReason({ ...job, error: weeklyPhotoUnavailable }), weeklyPhotoAction);
  assert.equal(weeklyRetryReason({ ...job, attempts: 3, error: blocked().message }), weeklyPhotoAction);
  assert.equal(weeklyRetryReason({ ...job, error: 'SOURCE_IMAGE_FETCH_FAILED_503' }), null);
});
