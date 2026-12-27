const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
const React = require('react');

function fixture(url, props = {}) {
  let state = 0; const errors = [], navigations = [], posts = [];
  const fakeReact = { ...React, useState: initial => {
    const index = state++;
    return [index === 0 ? true : initial, value => { if (index === 2) errors.push(value); }];
  } };
  const module = { exports: {} }, file = path.resolve(__dirname, '../components/BillingAction.tsx');
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, {
    module, exports: module.exports, URL,
    require: name => name === 'react' ? fakeReact : require(name),
    window: { location: { origin: 'https://rumisocialai.com', assign: value => navigations.push(value) } },
    fetch: async (address, options) => { posts.push({ address, options }); return { ok: true, json: async () => ({ url }) }; },
  }, { filename: file });
  const tree = module.exports.default({ trial: true, plan: 'starter', monthlyPriceUsd: 19, children: 'Start trial', ...props });
  function findButton(node) {
    if (!node || typeof node !== 'object') return null;
    if (node.type === 'button') return node;
    return [node.props?.children].flat(Infinity).map(findButton).find(Boolean);
  }
  return { errors, navigations, posts, click: () => findButton(tree).props.onClick() };
}

test('completed and already active trial checkouts navigate to their same-origin recovery guide', async () => {
  for (const suffix of ['/trial', '/trial?checkout=return']) {
    const f = fixture(`https://rumisocialai.com${suffix}`); await f.click();
    assert.deepEqual(f.navigations, [`https://rumisocialai.com${suffix}`]);
    assert.equal(JSON.parse(f.posts[0].options.body).acknowledgeTrial, true);
    assert.equal(f.errors.filter(Boolean).length, 0);
  }
});

test('trial return exception cannot navigate to arbitrary local routes, foreign hosts or injected return parameters', async () => {
  for (const url of [
    'https://rumisocialai.com/admin', 'https://evil.example/trial?checkout=return',
    'https://rumisocialai.com/trial?checkout=return&next=https://evil.example',
    'https://rumisocialai.com/trial#unexpected', 'https://user:password@rumisocialai.com/trial',
    'http://rumisocialai.com/trial', 'javascript:alert(1)',
  ]) {
    const f = fixture(url); await f.click(); assert.equal(f.navigations.length, 0, url);
    assert.equal(f.errors.at(-1), 'Invalid billing link.', url);
  }
});

test('ordinary checkout and customer portal retain Stripe-only navigation', async () => {
  for (const props of [{ trial: false }, { trial: false, portal: true }]) {
    const blocked = fixture('https://rumisocialai.com/trial?checkout=return', props); await blocked.click();
    assert.equal(blocked.navigations.length, 0); assert.equal(blocked.errors.at(-1), 'Invalid billing link.');
  }
  for (const url of ['https://checkout.stripe.com/session', 'https://billing.stripe.com/session']) {
    const accepted = fixture(url); await accepted.click(); assert.deepEqual(accepted.navigations, [url]);
  }
});
