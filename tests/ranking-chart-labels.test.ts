import assert from "node:assert/strict";
import { test } from "node:test";
import { chartLabelsFor, chartLabelsForObservations, withProvider } from "../src/app/builder/_leaderboards/ranking-chart-labels";
import type { RankedModel } from "../src/shared/ranking";

const astra: RankedModel = {
  rowId: "astra", name: "GPT-6.2 Astra (max)", provider: "OpenAI", score: 62, cost: 4, publicApi: true,
};
const standard = { ...astra, rowId: "standard", serviceTier: "标准", endpoint: "standard-v2" };
const fast = { ...astra, rowId: "fast", serviceTier: "加速", endpoint: "fast", cost: 8 };

test("labels keep ordinary names intact while distinguishing tiers, endpoints and providers", () => {
  const [plain] = chartLabelsFor([astra]);
  assert.deepEqual(plain, { name: "GPT-6.2 Astra", effort: "max", full: astra.name, detail: "", compact: astra.name });
  const labels = chartLabelsFor([standard, fast]);
  assert.deepEqual(labels.map(label => label.compact), [astra.name + " · 标准", astra.name + " · 加速"]);
  assert.deepEqual(labels.map(label => label.detail), ["标准 · standard-v2", "加速 · fast"]);
  const [one, two] = chartLabelsFor([standard, { ...fast, serviceTier: "标准" }]);
  assert.ok(one.compact.startsWith(astra.name + " · "));
  assert.ok(one.compact.endsWith("-v2"));
  assert.equal(Array.from(one.compact).length, 31);
  assert.equal(two.compact, astra.name + " · fast");
  const [hosted, other] = chartLabelsFor([standard, { ...standard, rowId: "other", provider: "Hosted" }]);
  assert.equal(hosted.detail, "标准 · standard-v2 · OpenAI");
  assert.equal(withProvider(other, "Hosted"), other.full);
  assert.equal(withProvider(labels[0], "OpenAI"), hosted.full);
});

test("short names retain an effort and endpoint suffix without splitting Unicode characters", () => {
  const name = "性能" + "🟦".repeat(36) + " · 档位：自定义";
  const endpoint = "endpoint-" + "a".repeat(48);
  const labels = chartLabelsFor([{ ...standard, name, endpoint: endpoint + "-1" }, { ...fast, name, endpoint: endpoint + "-2", serviceTier: "标准" }]);
  labels.forEach((label, index) => {
    assert.ok(Array.from(label.compact).length <= 31);
    assert.ok(label.compact.includes("(自定义)"));
    assert.ok(label.compact.endsWith("-" + (index + 1)));
    assert.ok(!/[\uD800-\uDFFF]/u.test(label.compact));
    assert.equal(label.full, name + " · 标准 · " + endpoint + "-" + (index + 1));
  });
});

test("duplicate labels use stable identities and leave the editable source untouched", () => {
  const first = Object.freeze({ ...standard, rowId: "first" });
  const last = Object.freeze({ ...standard, rowId: "last" });
  const rows = Object.freeze([last, first]);
  const labels = chartLabelsFor(rows);
  assert.deepEqual(labels, [...chartLabelsFor([first, last])].reverse());
  assert.notEqual(labels[0].compact, labels[1].compact);
  assert.ok(labels[1].full.endsWith("配置 1"));
  assert.equal(first.name, astra.name);
});

test("raw observation labels remain stable between charts with different ranks", () => {
  const first = Object.freeze({ ...astra, sourceObservation: 1, rowId: "first", score: 0 });
  const second = Object.freeze({ ...astra, sourceObservation: 2, rowId: "second", score: -2 });
  const reordered = chartLabelsForObservations([second, first]);
  assert.deepEqual(reordered.map(label => label.detail), ["原点 2", "原点 1"]);
  assert.deepEqual(reordered, [...chartLabelsForObservations([first, second])].reverse());
  const repeat = chartLabelsForObservations([first, {...first,rowId:"first-copy"}]);
  assert.notEqual(repeat[0].full, repeat[1].full);
  assert.ok(repeat.every(label=>label.detail.startsWith("原点 1")));
  assert.deepEqual(chartLabelsForObservations([standard,fast]),chartLabelsFor([standard,fast]));
});
