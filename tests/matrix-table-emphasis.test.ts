import assert from "node:assert/strict";
import { test } from "node:test";
import { matrixTableCellCues, matrixTableColumns, matrixTableLegend } from "../src/app/builder/studio/_matrix/matrix-table-emphasis";
import { matrixToMarkdown } from "../src/app/builder/markdown-export";
import { defaultMatrixAppearance, type MatrixDraft } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { matrixPublication } from "../src/shared/matrix-scoring";
import { nativeMatrixFigureColumnKey, type FigureFrame } from "../src/shared/figure-frame";
import type { ChartMeasure, MetricChartSpec } from "../src/shared/charts/chart-spec";

const baseMeasure = { unit: "ms", format: "number", scale: "linear", better: "lower", reversed: false } as const;
const measures: ChartMeasure[] = [
  { ...baseMeasure, label: "下须（P12.5）", role: "uncertainty" },
  { ...baseMeasure, label: "P25", role: "uncertainty" },
  { ...baseMeasure, label: "P50" },
  { ...baseMeasure, label: "P75", role: "uncertainty" },
  { ...baseMeasure, label: "上须（P85.125）", role: "uncertainty" },
  { ...baseMeasure, label: "样本数", role: "sample-count", better: "higher", unit: undefined },
];
const spec: MetricChartSpec = { kind: "matrix", title: "原作者标题", description: "作者说明保持原样", source: "合成来源", referenceUrl: "#", measures,
  rows: [
    [0, 0, 0, 1, 1, 0], [1, 2, 4, 5, 6, 8], [3, 5, 10, 11, 12, 4], [null, null, null, null, null, null],
  ].map(values => ({ name: "同名", provider: "合成厂", group: "合成组", values })) };
const columnIds = ["low", "q1", "median", "q3", "high", "samples"];
const draft: MatrixDraft = { spec, weights: [0, 0, 0, 0, 0, 0], presetId: "synthetic-stats",
  sortByWeighted: false, appearance: defaultMatrixAppearance, columnIds };
const publication = matrixPublication(draft, defaultMatrixPresentation("table"));

test("P12.5 metadata never receives automatic academic, heatmap or bar cues; zero-weight P50 stays comparable", () => {
  for (const mode of ["academic", "heatmap", "bars"] as const) {
    const cues = matrixTableCellCues(publication.previewSpec, mode);
    assert.deepEqual(cues.flatMap((cue, index) => cue ? [index] : []), [2], mode);
    assert.deepEqual(cues[2]?.leaders, mode === "heatmap" ? undefined : { best: 0, second: 4 });
    assert.deepEqual(cues[2]?.normalized, mode === "academic" ? undefined : [1, 0.6, 0, null]);
  }
  assert.equal(publication.displayAverage, false);
  assert.ok(publication.weightedRows.every(row => row.weightedScore === null));
  assert.deepEqual(spec.rows[0].values, [0, 0, 0, 1, 1, 0]);
  assert.ok(spec.rows[3].values.every(value => value === null));
});

test("paper legend describes only visible scoring columns and follows stable-ID column visibility", () => {
  const key = nativeMatrixFigureColumnKey(columnIds[2], measures[2])!;
  const frame: FigureFrame = { version: 1, layout: "aa", ratio: "auto",
    title: "normal", subtitle: "normal", watermark: "hidden", source: "bottom", legend: "auto",
    padding: 20, plotHeight: 0, borderWidth: 0, borderColor: "#000000", radius: 0, background: "auto", gap: 0,
    rankColumns: [{ key, hidden: true }],
  };
  const { visible } = matrixTableColumns(measures, columnIds, frame);
  assert.deepEqual(visible, [0, 1, 3, 4, 5]);
  for (const mode of ["academic", "heatmap", "bars"] as const) {
    assert.equal(matrixTableLegend(mode, visible.map(index => measures[index])), "统计列不标优劣 · 模型排榜工作台");
    assert.match(matrixTableLegend(mode, measures), /计分列.*统计列不标优劣/);
    assert.doesNotMatch(matrixTableLegend(mode, [{ ...measures[2], role: "score" }]), /统计列/);
  }
});

test("Markdown bolds comparable scores only and preserves metadata zero, missing, and the author's text", () => {
  const text = matrixToMarkdown(spec, publication.weightedRows, publication.displayAverage, publication.weightedFormat);
  assert.match(text, /作者说明保持原样/);
  const rows = text.split("\n").filter(line => line.startsWith("| 同名 "));
  assert.equal(rows.length, 4);
  assert.match(rows[0], /\| 0 \| 0 \| \*\*0\*\* \| 1 \| 1 \| 0 \|$/);
  assert.doesNotMatch(rows[1], /\*\*/);
  assert.match(rows[3], /\| — \| — \| — \| — \| — \| — \|$/);
  assert.doesNotMatch(text, /加权综合分/);
});
