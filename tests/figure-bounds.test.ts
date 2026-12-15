import { test } from "node:test";
import assert from "node:assert/strict";
import { figureBounds, measureFigureValues } from "../src/app/builder/figure-bounds";

test("styled distribution labels mark approximations without changing exact endpoints", () => {
  const boundaries = Object.freeze([60, 61.666666666666664, 63.333333333333336, 65]);
  assert.deepEqual(figureBounds(boundaries), {
    labels: ["60", "≈61.67", "≈63.33", "65"], approximate: true,
  });
  assert.deepEqual(figureBounds([56.5, 65, 65]), { labels: ["56.5", "65", "65"], approximate: false });
  assert.deepEqual(figureBounds([0, 0]), { labels: ["0", "0"], approximate: false });
});

test("styled histogram boundaries cannot collapse or reverse, including close scores and signed zero", () => {
  for (const boundaries of [
    [-1, -0.00000000001234567, 0, 0.00000000001234567, 1],
    [60.12345, 60.12345001, 60.12345002, 60.12345003],
    [0, Number.MIN_VALUE, 0.1, 0.10000000000000002],
    [10.000001, 10.000002, 10.000003, 10.000004],
  ]) {
    const { labels } = figureBounds(boundaries);
    const numbers = labels.map(label => Number(label.replace(/^≈/, "")));
    for (let i = 0; i < numbers.length; ++i) {
      assert.ok(Number.isFinite(numbers[i]));
      if (i) assert.ok(numbers[i - 1] < numbers[i], JSON.stringify(labels));
      assert.equal(labels[i].startsWith("≈"), numbers[i] !== boundaries[i]);
    }
  }
});

test("signed scores, units and exponent labels only admit whitespace as a break", () => {
  const labels = ["+1,572,802 tok/s", "-3,061,507 分", "0 (基准)", "1e-14%", "12.08 个百分点", "0"];
  const measured = measureFigureValues(labels);
  assert.deepEqual(measured.parts.map(parts => parts.join("")), labels);
  assert.deepEqual(measured.parts[0], ["+1,572,802", " ", "tok/s"]);
  assert.deepEqual(measured.parts[1], ["-3,061,507", " ", "分"]);
  assert.deepEqual(measured.parts[3], ["1e-14%"]);
  assert.ok(measured.tokenEm > 6 && measured.tokenEm < 8);
  assert.ok(measured.columnEm > measured.tokenEm);
  assert.equal(measureFigureValues([]).tokenEm, 1);
});
