import assert from "node:assert/strict";
import { test } from "node:test";
import { framePresets, nativeMatrixFigureColumnKey, type FigureLayout } from "../src/shared/figure-frame";
import { withFigureFrame } from "../src/shared/figure-style";
import { convertTimeDraftValues, migrateTimeColumnLayout } from "../src/shared/matrix-column-unit";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import type { ChartMeasure } from "../src/shared/charts/chart-spec";

test("explicit time conversion retains the same column's visual identity in the main and saved paper layouts", () => {
  const ms: ChartMeasure = { label: "延迟", unit: "ms", role: "score", format: "number", scale: "linear", better: "lower", reversed: false };
  const seconds = { ...ms, unit: "s" };
  const old = nativeMatrixFigureColumnKey("stable-time", ms)!;
  const incoming = nativeMatrixFigureColumnKey("stable-time", seconds)!;
  const other = nativeMatrixFigureColumnKey("different-column", ms)!;
  const active = { key: old, alias: "单次耗时", width: 240, digits: 5, showUnit: true as const };
  const stale = { key: incoming, alias: "旧记录不可复活", width: 177 };
  const sameLabel = { key: other, width: 212, digits: 2 };
  const square: FigureLayout = { ...framePresets[0].frame, ratio: "1:1", rankColumns: [active, stale], rankOrder: [incoming, old] };
  const vertical: FigureLayout = { ...framePresets[0].frame, ratio: "9:16", rankColumns: [sameLabel, { ...active, width: 260 }], rankOrder: [other, old] };
  const presentation = { ...defaultMatrixPresentation("table"), figureStyle: withFigureFrame(undefined, {
    ...framePresets[0].frame, rankColumns: [sameLabel, stale, active], rankOrder: [incoming, other, old],
    layouts: { "1:1": square, "9:16": vertical },
  }) };
  const original = JSON.stringify(presentation);
  const actual = migrateTimeColumnLayout(presentation, "stable-time", ms, seconds)?.figureStyle?.frame;
  assert.deepEqual(actual?.rankColumns, [sameLabel, { ...active, key: incoming }]);
  assert.deepEqual(actual?.rankOrder, [other, incoming]);
  assert.deepEqual(actual?.layouts?.["1:1"]?.rankOrder, [incoming]);
  assert.equal(actual?.layouts?.["9:16"]?.rankColumns?.[1].width, 260);
  assert.deepEqual(actual?.layouts?.["9:16"]?.rankOrder, [other, incoming]);
  assert.equal(JSON.stringify(presentation), original);
  assert.equal(migrateTimeColumnLayout(presentation, "unknown-id", ms, seconds), presentation);
  assert.deepEqual(convertTimeDraftValues([null, 0, 5], "ms", "s").values, [null, 0, .005]);
});

test("conflicting time written in an authored alias blocks conversion in any saved layout", () => {
  const ms: ChartMeasure = { label: "延迟", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: false };
  const seconds = { ...ms, unit: "s" };
  const id = "stable-time";
  const old = nativeMatrixFigureColumnKey(id, ms)!;
  const portrait: FigureLayout = { ...framePresets[0].frame, ratio: "9:16",
    rankColumns: [{ key: old, alias: "单次耗时（毫秒）" }] };
  const presentation = { ...defaultMatrixPresentation("table"),
    figureStyle: withFigureFrame(undefined, { ...framePresets[0].frame, layouts: { "9:16": portrait } }) };
  const original = JSON.stringify(presentation);
  assert.throws(() => migrateTimeColumnLayout(presentation, id, ms, seconds), /别名末尾单位/);
  assert.equal(JSON.stringify(presentation), original);
});
