import assert from "node:assert/strict";
import { test } from "node:test";
import { formatScore, relativeScorePercent, scoreAxis, signedScoreAxis } from "../src/app/builder/model-ranking";

test("score axes stay finite and bounded from subnormal values to ordinary rankings", () => {
  for (const value of [Number.MIN_VALUE, 1e-322, 1e-310, 1e-8, 1e-7, 1e9, Number.MAX_VALUE]) {
    const { maximum, ticks } = scoreAxis(value);
    assert.ok(maximum >= value && maximum === ticks.at(-1));
    assert.ok(ticks.length >= 2 && ticks.length <= 9);
    assert.ok(ticks.every((tick, index) => Number.isFinite(tick) && (index === 0 || tick > ticks[index - 1])));
    assert.notEqual(formatScore(value), "0");
    assert.notEqual(formatScore(-value), "-0");
  }
  assert.deepEqual(scoreAxis(65 * 1.12), { maximum: 80, ticks: [0, 20, 40, 60, 80] });
  assert.throws(() => scoreAxis(Infinity), RangeError);
});

test("only all-zero scores need a default positive extent", () => {
  assert.equal(formatScore(-0), "0");
  assert.equal(signedScoreAxis(0, 0, undefined).maximum, 1);
  const negative = signedScoreAxis(-1e-7, 0, undefined);
  assert.equal(negative.maximum, 0);
  assert.equal(negative.minimum, -1e-7);
  const mixed = signedScoreAxis(-1e-8, 1e-7, undefined);
  assert.equal(mixed.ticks.filter(tick => tick === 0).length, 1);
  assert.equal(mixed.maximum, 1e-7);
  assert.equal(mixed.minimum, -1e-8);
});

test("relative differences require two positive ratio measurements", () => {
  assert.equal(relativeScorePercent("IPS 净分", 0.000324, 0.000251), null);
  assert.equal(relativeScorePercent("分数", 0.000324, -0.000494), null);
  assert.equal(relativeScorePercent("成本", 0, 1), null);
  assert.equal(relativeScorePercent("成本", 1, -1), null);
  assert.equal(relativeScorePercent("USD/任务", 4, 3), 25);
  assert.equal(relativeScorePercent("耗时", 4, 6), 50);
});
