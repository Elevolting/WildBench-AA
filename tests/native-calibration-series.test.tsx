import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ChartView, chartDrawing } from "../src/app/builder/chart-library/chart-library-artwork";
import { distinguishSeries } from "../src/app/builder/chart-library/series-identity";
import { xyGroups } from "../src/app/builder/chart-library/xy-view";
import { defaultChartAppearance, readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import { StudioCalibrationFigure } from "../src/app/builder/studio/_matrix/studio-calibration-figure";
import { figurePresets, seriesPaint, type FigureStyle } from "../src/shared/figure-style";
import type { XYChartSpec } from "../src/shared/charts/chart-spec";

const series = "共用曲线";
const axis = { label: "原比例", format: "percent", scale: "linear", better: "higher", reversed: false };
const authored: FigureStyle = { ...figurePresets[0].style, localOnly: true,
  series: [{ id: series, color: "#0055aa", lineStyle: "dotted", pointShape: "diamond" }] };
const appearance = { ...defaultChartAppearance, figureStyle: authored };
const meta = { title: "原作标题", description: "原作者说明", source: "合成出处", referenceUrl: "#" };
function calibration(by: readonly string[], raw = true): XYChartSpec {
  const chart = { ...meta, kind: "calibration", x: axis, y: axis };
  const observations = by.flatMap((provider, i) => [0.25, 0.75].flatMap((confidence, j) =>
    Array.from({ length: 20 }, (_, a) => ({ name: "同名", provider, series, benchmark: "原基准", confidence, correct: a < (i === j ? 5 : 15) }))));
  const spec = readChartDocument(JSON.stringify({ ...chart, calibrationObservations: observations })).spec;
  if (spec.kind !== "calibration") throw new Error("fixture");
  if (raw) return spec;
  const detached = readChartDocument(JSON.stringify({ ...chart, points: spec.points })).spec;
  if (detached.kind !== "calibration") throw new Error("fixture");
  return detached;
}

function render(spec: XYChartSpec) {
  const drawing = chartDrawing(spec, appearance);
  const html = renderToStaticMarkup(<ChartView spec={spec} selectionVisible={false} onSelect={() => {}}
    onWeightsChange={() => {}} labelPosition="auto" paletteMode="provider" dark={false}
    library={{ settings: { ...appearance, figureStyle: drawing.projected }, update: () => {} }} />);
  return { drawing, html, legends: (html.match(/data-testid="chart-series-/g) ?? []).length };
}

test("raw native calibration uses separate computed populations in the real Gallery ChartView, with the original authored style key",
  () => {
    const spec = calibration(["合成甲", "合成乙"]), wire = serializeChartDocument({ spec, appearance });
    const entries = xyGroups(spec, false, true).entries;
    assert.deepEqual(entries.map(e => e.items.map(({ provider, x, y }) => [provider, x, y])), [
      [["合成甲", 25, 25], ["合成甲", 75, 75]], [["合成乙", 25, 75], ["合成乙", 75, 25]],
    ]);
    assert.equal(new Set(entries.map(e => e.choiceKey)).size, 2);
    assert.deepEqual(entries.map(e => e.paintKey), [series, series]);
    const { drawing, html, legends } = render(spec);
    assert.deepEqual(drawing.roster, [series]);
    assert.deepEqual(drawing.projected?.series, authored.series);
    assert.equal(legends, 2);
    assert.match(html, /同名（合成甲）/);
    assert.match(html, /同名（合成乙）/);
    assert.equal((html.match(/fill="#0055aa"/g) ?? []).length, 2);
    assert.equal((html.match(/stroke-dasharray="2 3"/g) ?? []).length, 2);
    assert.equal((html.match(/<path d="M12 2 L17 7 L12 12 L7 7 Z"/g) ?? []).length, 2);
    assert.match(html, /置信度每 0\.1 分箱/);
    assert.ok(!html.includes("本快照原始观测重算"));
    assert.equal(serializeChartDocument({ spec, appearance }), wire);
    const after = readChartDocument(wire);
    assert.deepEqual(after.appearance.figureStyle?.series, authored.series);
  });

test("a single native population and the old binned-only document do not gain new display/binding identities", () => {
  const single = calibration(["合成甲"]), detached = calibration(["合成甲", "合成乙"], false);
  for (const spec of [single, detached]) {
    const strict = xyGroups(spec, false, true).entries;
    assert.equal(strict.length, 1);
    assert.equal(strict[0].label, series);
    assert.equal(strict[0].choiceKey, undefined);
    assert.equal(strict[0].paintKey, undefined);
    assert.equal(render(spec).legends, 1);
  }
  assert.match(render(detached).html, /输入数据为已汇总的置信度分箱/);
  const figure = { ...authored, localOnly: undefined, applied: undefined };
  const fallback = { color: "#cc0000", dash: "solid", symbol: "circle" as const };
  const paint = seriesPaint(figure, series, [series], fallback);
  const refined = distinguishSeries(["group-a", "group-b"].map(choiceKey => ({
    ...paint, label: choiceKey, choiceKey, paintKey: series,
  })), figure, true);
  assert.ok(refined.every(p => p.dash === "2 3" && p.symbol === "diamond" && p.color === "#0055aa"));
});

test("the protected figure never promises sample labels that a multi-point PNG does not contain", () => {
  const spec = calibration(["合成甲", "合成乙"], false);
  const html = renderToStaticMarkup(<StudioCalibrationFigure derived={{ spec: { ...spec, kind: "calibration" },
    answered: 80, refused: 0, hasDisplayBins: true }}/>);
  assert.match(html, /悬停提示或普通派生 JSON 中查看，PNG 不逐点标注/);
  assert.ok(!html.includes("点旁的样本数"));
});
