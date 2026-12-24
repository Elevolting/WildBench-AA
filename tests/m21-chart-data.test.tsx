import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { readBenchmarkParticipant } from "../src/shared/benchmark-participant";
import { framePresets, figureRankColumnKey } from "../src/shared/figure-frame";
import { withFigureFrame } from "../src/shared/figure-style";
import { defaultMatrixAppearance, type MatrixDraft } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { defaultChartAppearance } from "../src/shared/charts/chart-document";
import { chartKinds, type MetricChartSpec, type XYChartSpec } from "../src/shared/charts/chart-spec";
import { ChartValues, GalleryData } from "../src/app/builder/chart-library/chart-data";
import { chartExamples } from "../src/app/builder/chart-library/examples";
import { MatrixDataTable } from "../src/app/builder/studio/_matrix/matrix-data-table";
import { useMatrixVisuals } from "../src/app/builder/studio/_matrix/studio-matrix-visuals";
import { nativeTableCopyFixture } from "./m17-native-table-copy-fixtures";
import { fixture } from "./m19-combination-gain-fixture";

test("every gallery kind exposes a named table on demand without modifying the artwork or its input", () => {
  assert.deepEqual(chartExamples.map(({ spec }) => spec.kind).sort(), [...chartKinds].sort());
  for (const { spec } of chartExamples) {
    const before = JSON.stringify(spec);
    const props = { spec, appearance: defaultChartAppearance, choices: {} };
    const closed = renderToStaticMarkup(<GalleryData {...props} />);
    assert.match(closed, /data-export-exclude="true"/);
    assert.match(closed, /<summary id="library-chart-data-toggle">/);
    assert.doesNotMatch(closed, /<table/);
    const data = renderToStaticMarkup(<ChartValues {...props} />);
    assert.match(data, /<caption>[^<]+<\/caption>/, spec.kind);
    assert.match(data, /<th scope="col">/, spec.kind);
    assert.match(data, /<th scope="row">/, spec.kind);
    assert.doesNotMatch(data, /NaN|undefined|Infinity/, spec.kind);
    assert.equal(JSON.stringify(spec), before);
  }
});

test("column choices preserve selected ties, missing values and the identity of same-name configurations", () => {
  const source = nativeTableCopyFixture("matrix");
  const rows = [fixture.entrants.HA, fixture.entrants.HAlo, fixture.entrants.A].map((item, i) => ({
    ...source.rows[i], name: item.displayName, participant: readBenchmarkParticipant(item, "entrant"),
    values: [i === 2 ? null : 0, i + 1, null],
  }));
  const spec: MetricChartSpec = { ...source, kind: "column", rows };
  const render = (selection: number[]) => renderToStaticMarkup(<ChartValues spec={{ ...spec, selection }}
    choices={{}} appearance={{ ...defaultChartAppearance, metricLabel: "原时延" }} />);
  const table = render([0, 1, 2]);
  assert.match(table, /原时延 · ms · 越低越好/);
  assert.match(table, /档位 max/);
  assert.match(table, /档位 low/);
  assert.equal(table.match(/0（并列第 1 名）/g)?.length, 2);
  assert.match(table, /<td>缺测<\/td>/);
  assert.doesNotMatch(table, /local-|实验-甲|entry-HA/);
  assert.doesNotMatch(render([1]), /档位 max|并列第|原能力|缺测<\/td>/);
});

test("rank table follows the authored visible columns, aliases and sort order", () => {
  const spec = nativeTableCopyFixture("matrix");
  const keys = spec.measures.map(figureRankColumnKey);
  const figureStyle = withFigureFrame(undefined, { ...framePresets[0].frame, rankColumns: [
    { key: keys[0], hidden: true }, { key: keys[1], alias: "能力别名" },
  ], rankOrder: [keys[2], keys[1], keys[0]] });
  const data = renderToStaticMarkup(<ChartValues spec={spec} choices={{ mode: "table", order: 0 }}
    appearance={{ ...defaultChartAppearance, figureStyle }} />);
  assert.doesNotMatch(data, /原时延/);
  assert.match(data, /按上下文排序/);
  assert.ok(data.indexOf("上下文 · tokens") < data.indexOf("能力别名 · 原能力"));
  assert.ok(data.indexOf("合成对照") < data.indexOf("合成同名"));
});

test("time-range projection counts actual observations and labels carried step values separately", () => {
  const { measures, ...source } = nativeTableCopyFixture("group");
  const spec: XYChartSpec = { ...source, kind: "step", x: { ...measures[0], format: "date", label: "时间", unit: "UTC" },
    y: measures[1], points: [0, 1000, 2000].map((x, i) => ({ x, y: i + 1, name: "点" + i, series: "一组", provider: "合成" })) };
  const range = { dates: "0,1000,2000", start: 500, end: 1500 };
  const data = renderToStaticMarkup(<ChartValues spec={spec} choices={{ range }} appearance={defaultChartAppearance} />);
  assert.match(data, /1 个观测点/);
  assert.equal(data.match(/阶梯延伸/g)?.length, 2);
  assert.doesNotMatch(data, /点2/);
});

function MatrixTable({ draft }: { draft: MatrixDraft }) {
  return <MatrixDataTable visuals={useMatrixVisuals(draft, defaultMatrixPresentation("table"), {})} />;
}

test("Studio data reads the published matrix roster without exposing excluded or hidden scores", () => {
  const spec = nativeTableCopyFixture("group");
  const draft: MatrixDraft = {
    presetId: "custom-saved", columnIds: ["wait", "window"], rowIds: ["alpha", "beta", "hidden"],
    weights: [1, 1], sortByWeighted: false, appearance: { ...defaultMatrixAppearance, participation: { 0: [0, 2] } },
    spec: { ...spec, kind: "matrix", rows: spec.rows.map((row, i) => i ? row : {
      ...row, participant: readBenchmarkParticipant(fixture.entrants.HAlo, "entrant"),
    }) },
  };
  const html = renderToStaticMarkup(<MatrixTable draft={draft} />);
  assert.match(html, /档位 low/);
  assert.match(html, /<td>0<\/td><td>缺测<\/td>/);
  assert.match(html, /<td>未参评<\/td><td>2<\/td>/);
  assert.doesNotMatch(html, /合成对照|<td>14<\/td>|local-|实验-甲/);
});
