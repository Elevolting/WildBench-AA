import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PersonalityView } from "../src/app/builder/chart-library/personality-views";
import { readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";

test("native heatmap labels original same-name observations, units and preferred directions separately from magnitude color", () => {
  const number = { format: "number", scale: "linear" };
  const source = {
    kind: "heatmap", title: "原热力图", description: "原作者说明", source: "合成来源", referenceUrl: "#",
    measures: [
      { ...number, label: "原效果（分）", unit: "分", better: "higher", reversed: false },
      { ...number, label: "原响应耗时", unit: "ms", better: "lower", reversed: true },
      { ...number, label: "原样本数", unit: "次", better: "higher", reversed: false, role: "sample-count" },
    ],
    rows: [
      { name: "同名", provider: "合成", group: "甲", sourceObservation: 11, values: [0, null, 0] },
      { name: "同名", provider: "合成", group: "乙", sourceObservation: 17, values: [8, 0, null] },
      { name: "另一组", provider: "合成", group: "丙", sourceObservation: 38, values: [25, 50, 3] },
    ],
  };
  const document = readChartDocument(JSON.stringify(source));
  if (document.spec.kind !== "heatmap") throw new Error("heatmap fixture");
  const before = serializeChartDocument(document);
  const html = renderToStaticMarkup(<PersonalityView spec={document.spec} />);
  const rows = [...html.matchAll(/<tr>(.*?)<\/tr>/g)].map(match => match[1]);
  assert.equal(rows.length, 4);
  assert.match(rows[0], /原效果（分）.*越高越好.*原响应耗时.*（ms）.*越低越好.*原样本数.*（次）.*统计信息 · 不计分/);
  assert.equal((rows[0].match(/（分）/g) ?? []).length, 1);
  assert.match(rows[1], /同名.*甲 · 原点 11.*原值 0.*缺测.*原值 0/);
  assert.match(rows[2], /同名.*乙 · 原点 17.*原值 8.*原值 0.*缺测/);
  assert.match(rows[3], /另一组.*丙 · 原点 38.*原值 25.*原值 50.*原值 3/);
  assert.match(rows[2], /0\.00<\/strong><small[^>]*>原值 0/);
  assert.match(rows[3], /1\.00<\/strong><small[^>]*>原值 50/);
  assert.match(html, /色阶只表示各列数值从低到高，不表示优劣/);
  assert.doesNotMatch(html, /privateOrigin|rawSha256|sourceRowId/);
  assert.equal(serializeChartDocument(document), before);
});

test("legacy heatmap does not invent source observations when the original has none", () => {
  const document = readChartDocument(JSON.stringify({
    kind: "heatmap", title: "旧作品", description: "作者", source: "来源", referenceUrl: "#",
    measures: [{ label: "未登记单位", better: "higher", format: "number", scale: "linear", reversed: false }],
    rows: [
      { name: "同名", provider: "合成", group: "甲", values: [0] },
      { name: "同名", provider: "合成", group: "甲", values: [null] },
    ],
  }));
  if (document.spec.kind !== "heatmap") throw new Error("heatmap fixture");
  const html = renderToStaticMarkup(<PersonalityView spec={document.spec} />);
  assert.match(html, /甲 · 本作品第 1 条.*原值 0.*甲 · 本作品第 2 条.*缺测/);
  assert.doesNotMatch(html, /原点 |（ms）|（分）/);
});
