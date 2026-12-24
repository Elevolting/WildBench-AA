import assert from "node:assert/strict";
import { test } from "node:test";
import { distinctRepeatedScatterTicks, linearDisplayTicks, makeLinearAxisTickFormatter, readAxisTickDecimals, readLinearAxisDisplay } from "../src/shared/charts/chart-axis-display";

test("author ticks keep zero, fractions and stable endpoints without growing an unbounded array", () => {
  assert.deepEqual(linearDisplayTicks(readLinearAxisDisplay({ min: -0.3, max: 0.3, step: 0.1 })), [-0.3,-0.2,-0.1,0,0.1,0.2,0.3]);
  assert.equal(linearDisplayTicks(readLinearAxisDisplay({ min: 0, max: 24 })), undefined);
  for (const bad of [
    { min: 1, max: 1 }, { min: 2, max: 1 }, { min: 0, max: Infinity }, { min: 0, max: 1, step: 0 },
    { min: 0, max: 1, step: -1 }, { min: 0, max: 100, step: 0.1 },
  ]) assert.throws(() => readLinearAxisDisplay(bad));
});


test("a very narrow representable display range retains distinct ticks near a large axis origin", () => {
  const min = 999999999999;
  const max = min + 0.015625;
  const step = 0.001953125;
  assert.deepEqual(linearDisplayTicks(readLinearAxisDisplay({ min, max, step })),
    Array.from({length:9},(_,i)=>min+i*step));
});

test("axis-only decimals keep raw percent and currency units and never display negative zero", () => {
  assert.equal(makeLinearAxisTickFormatter(2, "percent", [0, 12.3])(12.3), "12.30%");
  assert.equal(makeLinearAxisTickFormatter(2, "usd", [0, 2.5])(2.5), "$2.50");
  assert.equal(makeLinearAxisTickFormatter(1, "number", [0, 0.1])(-0.01), "0.0");
  for (const invalid of ["2", null, -1, 9, 1.25, NaN]) assert.throws(() => readAxisTickDecimals(invalid));
});

test("narrow explicit ticks increase precision and fall back to exact notation without aliases", () => {
  assert.equal(makeLinearAxisTickFormatter(0, "number", [0, 0.1])(0.1), "0.1");
  const crowded = [0, 0.00000000001, 0.00000000002];
  const fmt = makeLinearAxisTickFormatter(2, "number", crowded);
  assert.equal(new Set(crowded.map(fmt)).size, 3);
});

test("automatic tick positions retain enough digits independently of explicit range", () => {
  const format = makeLinearAxisTickFormatter(2, "number", []);
  assert.deepEqual([1, 1.01, 1.001, 1.0001, 1e-11].map(format), ["1.00", "1.01", "1.001", "1.0001", "1e-11"]);
});

test("duplicate scatter coordinates deduplicate display ticks without modifying observation order", () => {
  const x = [0, 1, 2, 0, -1, 3, 3];
  assert.deepEqual(distinctRepeatedScatterTicks(x, [-0.16, 2.16]), [0, 1, 2]);
  assert.deepEqual(x, [0, 1, 2, 0, -1, 3, 3]);
  assert.equal(distinctRepeatedScatterTicks([0, 1, 2, 3, 3], [0, 2]), undefined);
  assert.deepEqual(distinctRepeatedScatterTicks([4, 4], [3,5]), [4]);
});
