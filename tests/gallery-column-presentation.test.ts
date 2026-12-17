import assert from "node:assert/strict";
import test from "node:test";
import { applyGalleryColumnMark } from "../src/shared/charts/gallery-column-presentation";
import { readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import type { MetricChartSpec } from "../src/shared/charts/chart-spec";

const spec: MetricChartSpec = {
  kind: "column", title: "纯合成", description: "原文", source: "原出处", referenceUrl: "#",
  measures: [{label: "测试分数", format: "number", better: "higher", scale: "linear", reversed: false}],
  rows: Array.from({length: 2}, () => ({name: "同名测试", provider: "合成方", group: "合成", values: [0]})),
};

test("gallery column names and measurements stay unchanged when an exact draft target gains a style ID", () => {
  const legacy = readChartDocument(JSON.stringify(spec));
  assert.equal(legacy.appearance.columnMarks, undefined);
  const canonicalBefore = {title:spec.title,description:spec.description,source:spec.source,referenceUrl:spec.referenceUrl,
    kind:spec.kind,measures:spec.measures.map(({label,format,scale,better,reversed})=>({label,format,scale,better,reversed})),rows:spec.rows};
  assert.equal(serializeChartDocument(legacy), JSON.stringify(canonicalBefore, null, 2));
  const apply = applyGalleryColumnMark(spec, [], "current-row:2", {label:"展示名 · 原组",color:"#A63871"}, () => "col-b");
  assert.ok(apply);
  assert.deepEqual(apply.spec.rows, [spec.rows[0], {...spec.rows[1], galleryRowId: "col-b"}]);
  assert.deepEqual(apply.marks, [{id:"col-b",label:"展示名 · 原组",color:"#a63871"}]);
  const after = readChartDocument(serializeChartDocument({ spec:{...apply.spec,rows:[...apply.spec.rows].reverse()},
    appearance:{...legacy.appearance,columnMarks:apply.marks} }));
  assert.equal((after.spec as MetricChartSpec).rows[0].galleryRowId,"col-b");
  assert.equal((after.spec as MetricChartSpec).rows[1].galleryRowId,undefined);
  assert.deepEqual(after.appearance.columnMarks,apply.marks);
  assert.throws(() => readChartDocument(JSON.stringify({...spec,rows:[apply.spec.rows[1],apply.spec.rows[1]]})),/不能重复/);
  assert.throws(() => readChartDocument(JSON.stringify({...spec,libraryAppearance:{...legacy.appearance,columnMarks:apply.marks}})),/柱子样式/);
});
