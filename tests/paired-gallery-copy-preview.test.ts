import assert from "node:assert/strict";
import { test } from "node:test";
import type { Item } from "../src/shared/work-items";
import { isExactPairedGallerySource, pairedGalleryCopyPreview,
  pairedGalleryOriginalIndices } from "../src/app/builder/chart-library/paired-gallery-copy-preview";

const library = "synthetic-paired-library";
const spec = {
  kind: "paired", title: "原配对", description: "作者原话", source: "合成", referenceUrl: "#",
  measures: ["旧版", "新版"].map(label => ({ label, unit: "ms", format: "number", scale: "linear",
    better: "lower", reversed: true, comparisonGroup: "同一测试范围" })),
  rows: [
    { name: "同名", provider: "同厂", group: "甲组", values: [0, null], sourceObservation: 12 },
    { name: "隐藏", provider: "同厂", group: "隐藏组", values: [50, 60], hidden: true },
    { name: "同名", provider: "同厂", group: "乙组", values: [0.123456789, 0], sourceObservation: 41 },
  ],
};
function item(document = JSON.stringify(spec)): Item {
  return { id: "synthetic-source", version: 3, body: { id: "synthetic-source", kind: "chart", document } };
}

test("paired preview keeps whole left/right per original row, requiring explicit saved-index selection", () => {
  const source = item(), preview = pairedGalleryCopyPreview(library, source);
  assert.equal(preview.blocked, "");
  assert.deepEqual(preview.rows.map(row => [row.index, row.group, row.values, row.sourceObservation]), [
    [0, "甲组", [0, null], 12], [1, "隐藏组", [50, 60], undefined], [2, "乙组", [0.123456789, 0], 41],
  ]);
  assert.deepEqual(pairedGalleryOriginalIndices(preview, new Set()), []);
  assert.deepEqual(pairedGalleryOriginalIndices(preview, new Set([2, 0])), [0, 2]);
  assert.deepEqual(pairedGalleryOriginalIndices(preview, new Set([2])), [2]);
  assert.throws(() => pairedGalleryOriginalIndices(preview, new Set([1])), /不可用/);
  assert.equal(isExactPairedGallerySource(source, item(source.body.document + " ")), false);
  assert.equal(isExactPairedGallerySource({ ...source, version: 4 }, source), false);
});

test("ordinary legacy/mixed-unit preview remains readable but never makes a purported lossless copy eligible", () => {
  for (const [mutate, issue] of [
    [(source: typeof spec) => { source.measures[1].unit = "USD/task"; }, /单位不同/],
    [(source: typeof spec) => { Reflect.deleteProperty(source.measures[0], "unit"); Reflect.deleteProperty(source.measures[1], "unit"); }, /不猜测/],
    [(source: typeof spec) => { Reflect.deleteProperty(source.measures[1], "unit"); }, /不猜测/],
    [(source: typeof spec) => { Reflect.deleteProperty(source.measures[0], "comparisonGroup");
      Reflect.deleteProperty(source.measures[1], "comparisonGroup"); }, /明确登记相同的比较口径/],
    [(source: typeof spec) => { Object.assign(source.rows[2], { extraRaw: "不可丢" }); }, /未知字段/],
    [(source: typeof spec) => { Object.assign(source, { libraryAppearance: { theme: "dark", paletteMode: "provider", labelPosition: "auto" } }); }, /外观/],
  ] as const) {
    const variant = structuredClone(spec);
    mutate(variant);
    const preview = pairedGalleryCopyPreview(library, item(JSON.stringify(variant)));
    assert.match(preview.blocked, issue);
    assert.deepEqual(preview.rows[0].values, [0, null]);
    assert.deepEqual(pairedGalleryOriginalIndices(preview, new Set([0, 2])), []);
  }
});
