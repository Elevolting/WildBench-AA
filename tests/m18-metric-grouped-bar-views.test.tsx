import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { FrameLegend, StylePreview } from "../src/app/builder/chart-library/chart-preview";
import { MetricView } from "../src/app/builder/chart-library/metric-views";
import { defaultChartAppearance, serializeChartDocument } from "../src/shared/charts/chart-document";
import { nativeTableCopyFixture } from "./m17-native-table-copy-fixtures";

const colors = ["#423153", "#223847", "#825632"];

test("grouped bars keep both orientations, with the same author paper but no editing controls in previews", () => {
  const spec = nativeTableCopyFixture("group");
  const before = serializeChartDocument({ spec, appearance: defaultChartAppearance });
  for (const axis of ["model", "benchmark"] as const) {
    const library = { settings: { ...defaultChartAppearance, groupAxis: axis, groupColor: "benchmark" as const },
      update() { assert.fail("rendering cannot edit the saved chart"); } };
    const view = <MetricView spec={spec} rowColors={colors} selection={[2, 0]} library={library} />;
    const normal = renderToStaticMarkup(view);
    const preview = renderToStaticMarkup(<StylePreview.Provider value={true}>{view}</StylePreview.Provider>);
    assert.ok(normal.includes("横坐标：按模型") && normal.includes("横坐标：按测评榜单"));
    assert.match(normal, new RegExp('id="group-axis-' + axis + '"[^>]*aria-pressed="true"'));
    assert.equal(normal.includes('id="group-color-mode"'), axis === "model");
    assert.doesNotMatch(preview, /id="group-axis-(model|benchmark)"|id="group-color-mode"/);
    assert.ok(preview.includes('aria-label="系列预览"'));
    const hidden = renderToStaticMarkup(<FrameLegend.Provider value="hidden">{view}</FrameLegend.Provider>);
    assert.ok(!hidden.includes('data-frame-role="legend"'));
  }
  assert.equal(serializeChartDocument({ spec, appearance: defaultChartAppearance }), before);
});

test("composition views keep raw rows in author-selected order and never turn missing totals into zero", () => {
  const share = nativeTableCopyFixture("share");
  const source = serializeChartDocument({ spec: share, appearance: defaultChartAppearance });
  const library = { settings: { ...defaultChartAppearance, showRegisteredAxisUnits: true as const },
    update() { assert.fail("rendering cannot edit the saved chart"); } };
  const html = renderToStaticMarkup(<MetricView spec={share} rowColors={colors} library={library} selection={[2, 1, 0]} />);
  assert.match(html, /组成总量：总耗时 · 原值单位：ms/);
  const content = html.slice(html.indexOf("<tbody>"), html.indexOf("</tbody>"));
  const rows = content.split("<tr>").slice(1);
  assert.equal(rows.length, 3);
  assert.match(rows[0], /合成对照.*2<small>25%<\/small>.*6<small>75%<\/small>.*>8</);
  assert.match(rows[1], /合成同名.*缺测.*8.*成分缺失/);
  assert.match(rows[2], /合成同名.*>0<.*>0<.*0（无占比）/);
  const stack = renderToStaticMarkup(<MetricView spec={{ ...share, kind: "stack" }} rowColors={colors} library={library} />);
  assert.match(stack, /成分缺失的项目不绘制总量/);
  assert.match(stack, /组成总量：总耗时 · 单位：ms/);
  assert.ok(!stack.includes("各组成项的原值和占比"));
  assert.equal(serializeChartDocument({ spec: share, appearance: defaultChartAppearance }), source);
});
