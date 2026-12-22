import assert from "node:assert/strict";
import { test } from "node:test";
import { pairedAxisCompatibility } from "../src/shared/charts/paired-axis-compatibility";
import { defaultChartAppearance, readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import type { ChartMeasure } from "../src/shared/charts/chart-spec";
import { editableChartCopy } from "../src/shared/charts/editable-chart-copy";

const measure = (label: string, overrides: Partial<ChartMeasure> = {}): ChartMeasure => ({
  label, format: "number", better: "lower", scale: "linear", reversed: false, ...overrides,
});

test("paired legacy mismatch stays readable and byte-stable; axes cannot be shared and copy remains blocked", () => {
  const saved = JSON.stringify({
    kind: "paired", title: "既有配对", description: "保留作者原话", source: "原出处", referenceUrl: "#",
    measures: [measure("旧延迟", { unit: "ms" }), measure("每次成本", { unit: "USD/task" })],
    rows: [
      { name: "同名", provider: "同厂", group: "甲", values: [0, 0.123456789] },
      { name: "同名", provider: "同厂", group: "乙", values: [null, 5] },
    ],
  }, null, 2);
  const chart = readChartDocument(saved);
  assert.equal(chart.spec.kind, "paired");
  if (chart.spec.kind !== "paired") return;
  assert.equal(pairedAxisCompatibility(chart.spec.measures), "different-units");
  assert.deepEqual(chart.spec.rows.map(row => row.values), [[0, 0.123456789], [null, 5]]);
  assert.equal(chart.spec.description, "保留作者原话");
  const canonical = serializeChartDocument({ ...chart, appearance: defaultChartAppearance });
  assert.equal(serializeChartDocument(readChartDocument(canonical)), canonical);
  assert.deepEqual(JSON.parse(canonical), JSON.parse(saved));
  assert.throws(() => editableChartCopy(chart.spec, undefined, (axis, index) => axis + "-synth-" + index), /配对/);
});

test("paired display never infers a unit from a name or number format, and preserves matching registered AA axes", () => {
  const a = measure("甲 (ms)", { unit: "ms" });
  assert.equal(pairedAxisCompatibility([a, measure("乙", { unit: "ms" })]), "shared");
  assert.equal(pairedAxisCompatibility([a, measure("乙", { unit: "毫秒" })]), "different-units");
  assert.equal(pairedAxisCompatibility([a, measure("乙 (ms)")]), "unverified-unit");
  assert.equal(pairedAxisCompatibility([measure("甲旧", { format: "usd" }), measure("乙旧", { format: "usd" })]), "legacy-unregistered");
  assert.equal(pairedAxisCompatibility([a, measure("指标口径不同", { unit: "ms", comparisonGroup: "另一口径" })]), "incompatible-axis");
  assert.equal(pairedAxisCompatibility([a, measure("组成总量不同", { unit: "ms", componentOf: "另一总量" })]), "incompatible-axis");
  assert.equal(pairedAxisCompatibility([a, measure("比较方向不同", { unit: "ms", better: "higher" })]), "incompatible-axis");
});
