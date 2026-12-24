import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PointLabels } from "../src/app/builder/point-labels";
import { coincidentPointQualifiers } from "../src/app/builder/point-label-coincidence";
import { XYView } from "../src/app/builder/chart-library/xy-view";
import { readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import { editablePointLabels, pointLabelKey, readPointLabelOffsets } from "../src/shared/charts/point-label-offsets";

const a = { name: "同名重叠", provider: "合成甲", series: "甲", x: 4.125, y: 5.625 };
const b = { ...a, provider: "合成乙", series: "乙" };
const axis = { label: "原轴", unit: "ms", scale: "linear", format: "number", better: "lower", reversed: false };
const spec = readChartDocument(JSON.stringify({ kind: "scatter", title: "分开同名原点", description: "作者原样",
  source: "仅合成出处", referenceUrl: "#", x: axis, y: axis, points: [a, b] })).spec;
if (spec.kind !== "scatter") throw new Error("fixture");
const keyA = pointLabelKey(a), keyB = pointLabelKey(b);
const manual = [{ key: keyA, dx: 20, dy: 0 }, { key: keyB, dx: 0, dy: 20 }];
const geometry = { offset: { left: 99, top: 16, width: 473, height: 269 },
  xAxisMap: { "0": { scale: (x: number) => 99 + x * 47.3 } },
  yAxisMap: { "0": { scale: (y: number) => 16 + (10 - y) * 26.9 } } };

test("the real R61 overlap separates its drawn labels, keeps both on the exact dot and never rewrites saved offsets", () => {
  const labels = coincidentPointQualifiers([a, b]);
  const fixture = [a, b].map(point => ({ ...point, labelKey: pointLabelKey(point),
    coincidentQualifier: labels.get(pointLabelKey(point)) }));
  const render = (order: typeof fixture, highlight: string | null) =>
    renderToStaticMarkup(<svg><PointLabels models={order} selectedProvider={highlight} geometry={geometry} manual={manual} /></svg>);
  const normal = render(fixture, null);
  const positions = (markup: string) => [...markup.matchAll(/<text x="([^"]+)" y="([^"]+)"[^>]*>([^<]+)<\/text>/g)]
    .map(([, x, y, text]) => ({ x: Number(x), y: Number(y), text }));
  const rects = positions(normal);
  assert.equal(rects.length, 2);
  assert.deepEqual(new Set(rects.map(r => r.text)), new Set(["同名重叠 · 合成甲", "同名重叠 · 合成乙"]));
  assert.ok(Math.abs(rects[0].y - rects[1].y) >= 17);
  assert.equal((normal.match(/data-label-draw-separated="true"/g) ?? []).length, 1);
  const leaders = [...normal.matchAll(/<line x1="([^"]+)" y1="([^"]+)"/g)]
    .map(([, x, y]) => [Math.round(Number(x) * 1e4) / 1e4, Math.round(Number(y) * 1e4) / 1e4]);
  assert.deepEqual(leaders, [[294.1125, 133.6875], [294.1125, 133.6875]]);
  assert.deepEqual(positions(render([...fixture].reverse(), "合成乙")), rects);
  assert.deepEqual(readPointLabelOffsets(manual, [a, b]), manual);
  const document = readChartDocument(JSON.stringify({ ...spec, libraryAppearance: { theme: "aa",
    paletteMode: "provider", labelPosition: "auto", pointLabelOffsets: manual } }));
  const wire = serializeChartDocument(document);
  assert.ok(!wire.includes("同名重叠 · 合成"));
  assert.deepEqual(readChartDocument(wire).appearance.pointLabelOffsets, manual);
  const actualChart = renderToStaticMarkup(<XYView spec={spec} pointLabelOffsets={manual} />);
  assert.match(actualChart, /引线指向原测点/);
});

test("a real discriminator stays necessary; exact duplicates remain unavailable for individual editing", () => {
  const alternate = { ...a, series: "原系列二" };
  assert.equal(coincidentPointQualifiers([a, alternate]).get(pointLabelKey(alternate)), "合成甲（系列 原系列二）");
  assert.equal(coincidentPointQualifiers([a, a]).size, 0);
  assert.deepEqual(editablePointLabels([a, a]).map(item => item.key), [null, null]);
  assert.equal(coincidentPointQualifiers([a, { ...b, x: b.x + 1 }]).size, 0);
  assert.throws(() => readPointLabelOffsets([manual[0]], [a, a]), TypeError);
});
