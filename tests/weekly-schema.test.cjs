const test = require("node:test");
const assert = require("node:assert/strict");
const schema = require("../lib/ai/campaign-schema.json");
test("weekly response requires seven complete days in a strict object", () => {
  const days = schema.properties.days;
  assert.deepEqual(schema.required, ["days"]);
  assert.equal(days.type, "array");
  assert.equal(days.minItems, 7);
  assert.equal(days.maxItems, 7);
  for (const node of [schema, days.items]) {
    assert.equal(node.type, "object");
    assert.equal(node.additionalProperties, false);
    assert.deepEqual(node.required, Object.keys(node.properties));
  }
  assert.deepEqual(days.items.required, ["day","postType","fluxPrompt","headline","subheadline","badgeText","caption"]);
  assert.equal(days.items.properties.day.enum.length, 7);
});

test("generation enforces local copy word limits before drafts are returned", () => {
  const props = schema.properties.days.items.properties;
  for (const [key, min, max] of [["headline",2,3],["subheadline",5,8],["badgeText",2,4]]) {
    const pattern = new RegExp(props[key].pattern);
    for (let n=1;n<=10;n++) assert.equal(pattern.test(Array(n).fill("WORD").join(" ")), n>=min && n<=max);
  }
});
