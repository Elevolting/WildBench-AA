import assert from "node:assert/strict";
import { test } from "node:test";
import { appearanceForSpec, defaultChartAppearance, readChartDocument, serializeChartDocument } from "../src/app/builder/chart-library/chart-document";
import { chartExamples } from "../src/app/builder/chart-library/chart-examples";
import { readChartSpec } from "../src/shared/charts/chart-spec";

test("legacy ChartSpec and styled chart files share compatible root fields", () => {
  const column = chartExamples.find(example => example.spec.kind === "column")?.spec;
  if (column?.kind !== "column") throw new TypeError("Missing column example");
  const original = readChartDocument(JSON.stringify(column));
  assert.deepEqual(original.appearance, defaultChartAppearance);
  assert.deepEqual(JSON.parse(serializeChartDocument(original)), JSON.parse(JSON.stringify(original.spec)));
  const appearance = { ...original.appearance, theme: "warm", metricLabel: column.measures[2].label } as const;
  const text = serializeChartDocument({ ...original, appearance });
  assert.deepEqual(readChartDocument(text).appearance, appearance);
  assert.deepEqual(readChartSpec(text), original.spec);
  const renamed = { ...column, measures: column.measures.map((item, n) => n === 2 ? { ...item, label: "替换指标" } : item) };
  assert.equal(appearanceForSpec(appearance, renamed).metricLabel, undefined);
  assert.equal(appearanceForSpec(appearance, { ...column, measures: [...column.measures].reverse() }).metricLabel, appearance.metricLabel);
  assert.throws(() => readChartDocument(serializeChartDocument({ spec: renamed, appearance })), TypeError);
});

test("group axis and color choices remain local to a compatible chart", () => {
  const chart = chartExamples.find(example => example.spec.kind === "group")?.spec;
  if (chart?.kind !== "group") throw new TypeError("Missing group example");
  const appearance = { ...defaultChartAppearance, groupAxis: "benchmark", groupColor: "benchmark" } as const;
  assert.deepEqual(readChartDocument(serializeChartDocument({ spec: chart, appearance })).appearance, appearance);
  assert.deepEqual(appearanceForSpec(appearance, { ...chart, kind: "column" }), defaultChartAppearance);
  for (const patch of [{ groupAxis: 4 }, { groupColor: "unlisted" }, { theme: "unsupported" }, { paletteMode: false }]) {
    assert.throws(() => readChartDocument(JSON.stringify({ ...chart, libraryAppearance: { ...appearance, ...patch } })), TypeError);
  }
});
