const test = require('node:test'), assert = require('node:assert/strict');
const { load } = require('./helpers/weekly-load.cjs');
const { trialSessionCollectsOnlyCards, TRIAL_EXCLUDED_METHODS } = load('lib/billing/trial-payment-methods.ts');
test('Stripe card trial accepts its observed hidden-Link response and rejects visible Link or non-card methods', () => {
  // Confirmed in Stripe Sandbox: disabling Link does not remove it from the computed list.
  const observed = { payment_method_types: ['card', 'link'], wallet_options: { link: { display: 'never' } } };
  assert.equal(trialSessionCollectsOnlyCards(observed), true);
  assert.equal(trialSessionCollectsOnlyCards({ payment_method_types: ['card'] }), true);
  for (const bad of [
    { ...observed, wallet_options: { link: { display: 'auto' } } },
    { payment_method_types: ['card', 'link'] },
    { ...observed, payment_method_types: ['card', 'us_bank_account'] },
    { ...observed, payment_method_types: ['link'] },
    { payment_method_types: [] },
  ]) assert.equal(trialSessionCollectsOnlyCards(bad), false);
  assert.equal(TRIAL_EXCLUDED_METHODS.includes('link'), false, 'Stripe rejects Link in excluded_payment_method_types');
});
