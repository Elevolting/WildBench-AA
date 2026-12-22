import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  assertBenchmarkEditionMatrixSource, assertBenchmarkEditionMatrixUpdate, benchmarkEditionSourceUtf8, BenchmarkEditionSourceConflict,
  createBenchmarkEditionMatrixWork, editBenchmarkEditionMatrixWork, exportUnlinkedBenchmarkEditionChart,
  projectBenchmarkEditionMatrixToGallery, readBenchmarkEditionMatrixSource, readBenchmarkEditionMatrixWork,
  writeBenchmarkEditionMatrixWork,
} from "../src/shared/charts/benchmark-edition-matrix-work";
import { readChartDocument } from "../src/shared/charts/chart-document";
import { readMatrixFile } from "../src/shared/matrix-document";
import { readPortable } from "../src/shared/work-items";

const name = { name: "同名模型", provider: "合成厂", group: "合成组" };
const protocolA = "合成协议 A · 20 条，包含空页";
const protocolB = "合成协议 B · 35 条，不含空页";
const sameDefinition = "只用来源报告的原分，不重复计算。";
const commonAxes = { format: "number", scale: "linear", reversed: false };
const chart = {
  kind: "benchmark-editions", title: "合成评测并排", description: "作者完整原话，两个版本各自分母。", source: "合成示例", referenceUrl: "#",
  editions: [
    { label: "v1 原稿", source: "合成来源旧版", protocol: protocolA, referenceUrl: "https://example.test/benchmark/v1" },
    { label: "v2 固定版", source: "合成来源新版", protocol: protocolB, referenceUrl: "https://example.test/benchmark/v2" },
  ],
  editionMetrics: [
    { label: "准确原分", unit: "分", maximum: 100, definitions: [sameDefinition, sameDefinition] },
    { label: "错误率", unit: "分数", maximum: 1, definitions: ["只统计左版文本。", "只统计右版匹配项。"] },
  ],
  measures: [
    { ...commonAxes, label: "左原分", unit: "分/20条", comparisonGroup: "覆盖范围 A", better: "higher" },
    { ...commonAxes, label: "右原分", unit: "分/35条", comparisonGroup: "覆盖范围 B", better: "higher" },
    { ...commonAxes, label: "左错误率", better: "lower" }, { ...commonAxes, label: "右错误率", better: "lower" },
  ],
  rows: [
    { ...name, publicApi: null, sourceObservation: 4, values: [0, null, .1, .2] },
    { ...name, publicApi: false, hidden: false, sourceObservation: 9, values: [9, 0, .3, null] },
    { ...name, hidden: true, values: [12, 13, .4, .5] },
  ],
  libraryAppearance: { theme: "dark", paletteMode: "distinct", labelPosition: "top" },
};
const raw = "\uFEFF" + JSON.stringify(chart, null, 2);
const id = "native-editions-private", library = "isolated-editions-tests";
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const origin = { id, library, version: 4, rawSha256: sha(benchmarkEditionSourceUtf8(raw)) };
const selection = { editionOrdinals: [1, 2], metricOrdinals: [2, 1], rowOrdinals: [2, 1] } as const;
const capture = () => createBenchmarkEditionMatrixWork(raw, origin, selection);
const head = { id, version: 4, trashed: false, body: { id, kind: "chart", document: raw } };

test("explicit fixed editions preserve original definitions, denominators, global appearance, distinct namesakes and 0/null", () => {
  const copy = capture(), wire = writeBenchmarkEditionMatrixWork(copy), cold = readBenchmarkEditionMatrixWork(wire);
  assert.equal(writeBenchmarkEditionMatrixWork(cold), wire);
  assert.deepEqual(cold.editionOrdinals, [1, 2]);
  assert.deepEqual(cold.native.spec.editions, chart.editions);
  assert.deepEqual(cold.native.spec.editionMetrics, chart.editionMetrics);
  assert.deepEqual(cold.native.spec.measures, chart.measures);
  assert.deepEqual(cold.native.appearance, chart.libraryAppearance);
  assert.equal(cold.native.spec.description, chart.description);
  assert.equal(cold.source.rowCount, 3);
  assert.deepEqual(cold.rows.map(row => row.rowOrdinal), [1, 2]);
  assert.notEqual(cold.rows[0].rowId, cold.rows[1].rowId);
  assert.deepEqual(cold.native.spec.rows, chart.rows.slice(0, 2));
  assert.deepEqual(cold.rows.map(row => row.captured), [[0, null, .1, .2], [9, 0, .3, null]]);
  const scoped = createBenchmarkEditionMatrixWork(raw, origin, { ...selection, metricOrdinals: [2], rowOrdinals: [2] });
  assert.deepEqual(scoped.native.spec.editionMetrics, [chart.editionMetrics[1]]);
  assert.deepEqual(scoped.native.spec.rows[0].values, [.3, null]);
  assert.equal(scoped.rows[0].rowId, cold.rows[1].rowId);
  assert.deepEqual(scoped.pairs[0], cold.pairs[1]);
  assert.throws(() => readMatrixFile(wire), /不是 WildBench/);
  assert.throws(() => readChartDocument(wire), /kind/);
  assert.throws(() => readPortable(JSON.stringify({ id, version: 1, body: { id, kind: "matrix", document: wire } })), /不是 WildBench/);
});

test("a retained pair can edit one current cell and reverses to the true native edited chart without any private marker or recalculation", () => {
  const copy = capture(), row2 = copy.rows[1].rowId, right = copy.pairs[0].columns[1].columnId;
  const changed = readBenchmarkEditionMatrixWork(editBenchmarkEditionMatrixWork(copy, [{ rowId: row2, columnId: right, value: 35 }]));
  assertBenchmarkEditionMatrixUpdate(copy, changed);
  assert.equal(changed.native.spec.valuesEdited, true);
  assert.deepEqual(changed.rows, copy.rows);
  assert.deepEqual(changed.native.spec.rows.map(row => row.values), [[0, null, .1, .2], [9, 35, .3, null]]);
  const native = projectBenchmarkEditionMatrixToGallery(changed);
  assert.equal(native.spec.description, chart.description);
  assert.deepEqual(native.spec.editions.map(item => item.protocol), [protocolA, protocolB]);
  assert.deepEqual(native.spec.editionMetrics, chart.editionMetrics);
  assert.deepEqual(native.appearance, chart.libraryAppearance);
  const visual = exportUnlinkedBenchmarkEditionChart(changed);
  assert.deepEqual(readChartDocument(visual), native);
  for (const token of [row2, right, id, library, origin.rawSha256, "captured", "rowOrdinal", "metricOrdinal"]) {
    assert.equal(visual.includes(token), false, token);
  }
  const restored = editBenchmarkEditionMatrixWork(changed, [{ rowId: row2, columnId: right, value: 0 }]);
  assert.equal(restored, writeBenchmarkEditionMatrixWork(copy));
  const editedRaw = JSON.stringify({ ...chart, valuesEdited: true });
  const editedOrigin = { ...origin, rawSha256: sha(benchmarkEditionSourceUtf8(editedRaw)) };
  const inherited = createBenchmarkEditionMatrixWork(editedRaw, editedOrigin, selection);
  const noChange = editBenchmarkEditionMatrixWork(inherited, [{ rowId: inherited.rows[1].rowId, columnId: inherited.pairs[0].columns[1].columnId, value: 0 }]);
  assert.equal(readBenchmarkEditionMatrixWork(noChange).native.spec.valuesEdited, true);
});

test("only same-library active exact UTF-8 and the complete selected cells authorize initial copy", () => {
  const copy = capture();
  assertBenchmarkEditionMatrixSource(copy, library, head, sha);
  assert.notEqual(sha(benchmarkEditionSourceUtf8(raw.slice(1))), origin.rawSha256);
  for (const alternative of [
    null, { ...head, version: 5 }, { ...head, trashed: true }, { ...head, body: { ...head.body, id: "other" } },
    { ...head, body: { ...head.body, document: raw.slice(1) } },
  ]) assert.throws(() => assertBenchmarkEditionMatrixSource(copy, library, alternative, sha), BenchmarkEditionSourceConflict);
  assert.throws(() => assertBenchmarkEditionMatrixSource(copy, "other-library", head, sha), BenchmarkEditionSourceConflict);
  const forged = structuredClone(copy);
  forged.native.spec.editions[1].protocol = "合成协议 B · 20 条";
  assert.throws(() => assertBenchmarkEditionMatrixSource(forged, library, head, sha), BenchmarkEditionSourceConflict);
  assert.throws(() => assertBenchmarkEditionMatrixUpdate(copy, forged), BenchmarkEditionSourceConflict);
  const rekeyed = structuredClone(copy);
  rekeyed.pairs[0].columns.reverse();
  assert.throws(() => writeBenchmarkEditionMatrixWork(rekeyed), /不能互换/);
  const changed = readBenchmarkEditionMatrixWork(editBenchmarkEditionMatrixWork(copy, [
    { rowId: copy.rows[0].rowId, columnId: copy.pairs[0].columns[0].columnId, value: 1 },
  ]));
  assert.throws(() => assertBenchmarkEditionMatrixSource(changed, library, head, sha), BenchmarkEditionSourceConflict);
});

test("missing edition, hidden source, dropped definition, duplicate key and ambiguous nonordinary appearance fail without guessing", () => {
  assert.throws(() => createBenchmarkEditionMatrixWork(raw, origin,
    { ...selection, editionOrdinals: [2, 1] as unknown as [1, 2] }), /不能交换/);
  assert.throws(() => createBenchmarkEditionMatrixWork(raw, origin, { ...selection, rowOrdinals: [3] }), /隐藏/);
  assert.throws(() => createBenchmarkEditionMatrixWork(raw, origin, { ...selection, metricOrdinals: [1, 1] }), /不能重复/);
  const denominator = structuredClone(chart);
  Object.assign(denominator.editionMetrics[0], { editionDenominators: [20, 35] });
  assert.throws(() => readBenchmarkEditionMatrixSource(JSON.stringify(denominator)), /不能|无法/);
  const duplicate = raw.replace('"editionMetrics": [', '"\\u0065ditionMetrics": [], "editionMetrics": [');
  assert.throws(() => readBenchmarkEditionMatrixSource(duplicate), /重复字段/);
  const rawNegativeZero = raw.replace(/\[\s*0,\s*null,/, "[ -0, null,");
  assert.throws(() => readBenchmarkEditionMatrixSource(rawNegativeZero), /负零/);
  const tampered = structuredClone(chart);
  Object.assign(tampered.libraryAppearance, { unknownStyle: "无法定位的私有行样式" });
  assert.throws(() => readBenchmarkEditionMatrixSource(JSON.stringify(tampered)), /外观|皮肤|样式/);
  const copy = capture(), row = copy.rows[0], binding = copy.pairs[0].columns[0];
  for (const value of [101, -1, -0, Infinity]) assert.throws(() => editBenchmarkEditionMatrixWork(copy,
    [{ rowId: row.rowId, columnId: binding.columnId, value }]), /原数/);
  const patch = { rowId: row.rowId, columnId: binding.columnId, value: 5 };
  assert.throws(() => editBenchmarkEditionMatrixWork(copy, [patch, patch]), /同一版本格/);
});
