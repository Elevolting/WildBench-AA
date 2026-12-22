import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { readChartDocument } from "../src/shared/charts/chart-document";
import { aggregateQuarterObservations, quarterLabelUtc, quarterStartUtc } from "../src/shared/charts/quarter-aggregation";
import { readNativeQuarterSource, readQuarterChoice, quarterSourceUtf8 } from "../src/shared/charts/quarter-snapshot-source";
import { assertQuarterSnapshotSource, assertQuarterSnapshotUpdate, createQuarterSnapshot, projectQuarterSnapshot, quarterSnapshotPointLimit,
  readQuarterSnapshot, serializeQuarterProjection, serializeQuarterSnapshot } from "../src/shared/charts/quarter-snapshot";
import { readMatrixFile } from "../src/shared/matrix-document";
import { readPortable } from "../src/shared/work-items";

const x = { label: "原 UTC 日期", format: "date", scale: "linear", better: "higher", reversed: false };
const y = { label: "原延迟", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true };
const q1 = Date.UTC(2026, 0), q2 = Date.UTC(2026, 3), q3 = Date.UTC(2026, 6), q4 = Date.UTC(2026, 9);
const fractional = q2 - .25;
const shared = { name: "同名", provider: "甲厂", series: "共享" };
const solo = { name: "同名", provider: "另厂", series: "单线" };
const observations = [
  { ...shared, x: fractional, y: 0, samples: 0, order: 0 },
  { ...shared, provider: "乙厂", x: q2, y: 8, order: -1 },
  // At UTC+08 it is already April 1, but QuarterView uses UTC and still puts it in Q1.
  { ...shared, provider: "乙厂", x: Date.UTC(2026, 2, 31, 18), y: 4, samples: 99 },
  { ...solo, x: q4, y: 7 },
  { ...shared, x: q2 + 3, y: 2, samples: 8 },
  { ...shared, x: q2 + 6, y: 4, order: 0 },
  { ...solo, x: q2 + 2, y: 0, samples: 0 },
];
const info = { kind: "quarter", title: "合成季度", description: "作者原话：不能把样本缺测当0。", source: "合成记录", referenceUrl: "#",
  x, y, seriesRole: "model" };
const raw = "\uFEFF" + JSON.stringify({ ...info, quarterAggregation: "median", points: observations }, null, 2);
const sha = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
const source = { id: "private-original-quarter", library: "private-quarter-library", version: 4, rawSha256: sha(quarterSourceUtf8(raw)) };
const all = { mode: "series", firstObservations: [1, 4] } as const;
const wire = serializeQuarterSnapshot;

test("quarter source keeps exact UTC coordinates, source order, original authorship and absent versus zero samples/order", () => {
  const snapshot = createQuarterSnapshot(raw, source, all);
  const text = wire(snapshot);
  const opened = readQuarterSnapshot(text);
  assert.equal(wire(opened), text);
  assert.deepEqual(opened.chart, { title: info.title, description: info.description, source: info.source, referenceUrl: "#",
    x, y, seriesRole: "model", quarterAggregation: "median" });
  assert.deepEqual(opened.observations.slice(0, 3).map(r => [r.rowId, r.sourceOrdinal, r.provider, r.utcEpochMs, r.captured]), [
    ["quarter-observation-1", 1, "甲厂", fractional, { value: 0, samples: 0, order: 0 }],
    ["quarter-observation-2", 2, "乙厂", q2, { value: 8, samples: null, order: -1 }],
    ["quarter-observation-3", 3, "乙厂", observations[2].x, { value: 4, samples: 99, order: null }],
  ]);
  assert.equal(quarterStartUtc(fractional), q1);
  assert.equal(quarterStartUtc(q2), q2);
  assert.equal(quarterLabelUtc(quarterStartUtc(Date.parse("0099-03-31T23:59:59.999Z"))), "99 Q1");
  assert.equal(quarterLabelUtc(quarterStartUtc(Date.parse("0099-04-01T00:00:00.000Z"))), "99 Q2");
  assert.deepEqual(opened.observations.map(r => r.sourceOrdinal), [1, 2, 3, 4, 5, 6, 7]);
});

test("explicit complete series, UTC quarter, and series-quarter scopes never infer rows from same names", () => {
  const { roster } = readNativeQuarterSource(raw);
  assert.deepEqual(roster.series.map(g => [g.series,g.firstObservation,g.total]), [["共享",1,5],["单线",4,2]]);
  const quarter = createQuarterSnapshot(raw, source, { mode: "quarters", firstObservations: [2] });
  assert.deepEqual(quarter.observations.map(r => r.sourceOrdinal), [2, 5, 6, 7]);
  const exact = createQuarterSnapshot(raw, source, { mode: "series-quarters", firstObservations: [2] });
  assert.deepEqual(exact.observations.map(r => r.sourceOrdinal), [2, 5, 6]);
  assert.equal(exact.origin.groups[0].utcStart, q2);
  const fullSeries = createQuarterSnapshot(raw, source, { mode: "series", firstObservations: [1] });
  assert.deepEqual(fullSeries.observations.map(r => r.sourceOrdinal), [1, 2, 3, 5, 6]);
  assert.throws(() => createQuarterSnapshot(raw, source, { mode: "series", firstObservations: [2] }), /完整季度组已变化/);
  assert.throws(() => readQuarterChoice({ mode: "quarters", firstObservations: [2, 2] }), /原序且不重复/);
  assert.throws(() => readQuarterChoice({ mode: "series-quarters", firstObservations: [7, 2] }), /原序且不重复/);
});

test("seasonal projection matches the current UTC sum/median and raw observation denominator, with null calendar gaps", () => {
  const result = projectQuarterSnapshot(createQuarterSnapshot(raw, source, all));
  assert.equal(result.timeZone, "UTC");
  assert.deepEqual(result.series, ["共享", "单线"]);
  assert.deepEqual(result.quarters, [
    { utcStart: q1, label: "2026 Q1", values: [2, null], observationCounts: [2, 0] },
    { utcStart: q2, label: "2026 Q2", values: [4, 0], observationCounts: [3, 1] },
    { utcStart: q3, label: "2026 Q3", values: [null, null], observationCounts: [0, 0] },
    { utcStart: q4, label: "2026 Q4", values: [null, 7], observationCounts: [0, 1] },
  ]);
  const sumRaw = JSON.stringify({ ...info, quarterAggregation: "sum", points: observations });
  const sum = projectQuarterSnapshot(createQuarterSnapshot(sumRaw, { ...source, rawSha256: undefined }, all));
  assert.deepEqual(sum.quarters.map(row => row.values), [[4, null], [14, 0], [null, null], [null, 7]]);
  const precision = [1e15, -1e15, -.05, .02].map(y => ({ x: q2, y, series: "排序规则" }));
  assert.equal(aggregateQuarterObservations(precision, "sum").quarters[0].values[0], 0);
  assert.notEqual(precision.reduce((s, point) => s + point.y, 0), 0);
  const publicJson = serializeQuarterProjection(createQuarterSnapshot(raw, source, all));
  for (const key of [source.id, source.library, source.rawSha256, "sourceOrdinal", "captured", "quarter-observation-", '"points"']) {
    assert.equal(publicJson.includes(key), false, key);
  }
  assert.throws(() => readNativeQuarterSource(publicJson), /不能从汇总柱/);
  assert.throws(() => readChartDocument(publicJson), /kind/);
});

test("quarter codec refuses aggregate-only/legacy or lossy input and requires same-library active byte proof", () => {
  const snapshot = createQuarterSnapshot(raw, source, all), privateText = wire(snapshot);
  const head = { id: source.id, version: source.version, trashed: false,
    body: { id: source.id, kind: "chart", document: raw } };
  assert.doesNotThrow(() => assertQuarterSnapshotSource(snapshot, source.library, head, sha));
  assert.throws(() => assertQuarterSnapshotSource(snapshot, source.library, head), /UTF-8/);
  assert.throws(() => assertQuarterSnapshotSource(snapshot, source.library, { ...head, body: { ...head.body, document: raw.slice(1) } }, sha), /UTF-8/);
  assert.throws(() => assertQuarterSnapshotSource(snapshot, "other", head, sha), /活动原版本/);
  assert.throws(() => assertQuarterSnapshotSource(snapshot, source.library, { ...head, version: 5 }, sha), /活动原版本/);
  assert.throws(() => assertQuarterSnapshotSource(snapshot, source.library, { ...head, trashed: true }, sha), /活动原版本/);
  for (const kind of ["chart", "matrix"]) assert.throws(() => readPortable(JSON.stringify({
    id: "quarter-private", version: 1, body: { id: "quarter-private", kind, document: privateText },
  })), /kind|不是 WildBench/);
  assert.throws(() => readMatrixFile(privateText), /不是 WildBench/);
  const loss = JSON.parse(raw.slice(1));
  loss.points[0].bucket = "确认不能丢的原数据";
  assert.throws(() => readNativeQuarterSource(JSON.stringify(loss)), /无法|无损/);
  assert.throws(() => readNativeQuarterSource(JSON.stringify({ ...info, points: observations })), /quarterAggregation/);
  const duplicate = raw.replace('"order": 0', '"ord\\u0065r": 1, "order": 0');
  assert.notEqual(duplicate, raw);
  assert.throws(() => readNativeQuarterSource(duplicate), /重复字段/);
  const negative = raw.replace('"samples": 0', '"samples": -0');
  assert.throws(() => readNativeQuarterSource(negative), /负零/);

  const forged = structuredClone(snapshot);
  forged.observations.splice(2, 1); // Omit a raw record, then falsely declare the reduced total.
  forged.origin.groups[0].total--;
  assert.doesNotThrow(() => wire(forged)); // Exact file structure is not a statement of source authenticity.
  assert.throws(() => assertQuarterSnapshotSource(forged, source.library, head, sha), /完整季度组/);
});

test("current edits can recompute the cohort without rewriting original dates, origin, sample absence or observed order", () => {
  const original = createQuarterSnapshot(raw, source, all);
  const edited = structuredClone(original);
  edited.observations[0].current = { value: 6, samples: null, order: 0 };
  assert.doesNotThrow(() => assertQuarterSnapshotUpdate(original, edited));
  const cold = readQuarterSnapshot(wire(edited));
  assert.deepEqual(cold.observations[0].captured, { value: 0, samples: 0, order: 0 });
  assert.deepEqual(cold.observations[0].current, { value: 6, samples: null, order: 0 });
  assert.equal(projectQuarterSnapshot(cold).quarters[0].values[0], 5);
  const timezoneChanged = structuredClone(original);
  timezoneChanged.observations[0].utcEpochMs = quarterStartUtc(fractional);
  assert.throws(() => assertQuarterSnapshotUpdate(original, timezoneChanged), /原 UTC/);
  const altered = structuredClone(original);
  altered.chart.quarterAggregation = "sum";
  assert.throws(() => assertQuarterSnapshotUpdate(original, altered), /聚合/);
  const reordered = structuredClone(original);
  reordered.observations.reverse();
  assert.throws(() => wire(reordered), /原记录顺序/);
});

test("oversized original groups do not truncate, and computed signed zero is never silently serialized as 0", () => {
  const tooMany = JSON.stringify({ ...info, quarterAggregation: "sum", points: Array.from({ length: quarterSnapshotPointLimit + 1 },
    (_, i) => ({ ...shared, x: q1 + i, y: 1 })) });
  assert.throws(() => createQuarterSnapshot(tooMany, source, { mode: "series", firstObservations: [1] }), /points.*500/);
  const subnormal = JSON.stringify({ ...info, quarterAggregation: "median", points: [
    { ...shared, x: q1, y: -Number.MIN_VALUE }, { ...shared, x: q1, y: 0 },
  ] });
  const snapshot = createQuarterSnapshot(subnormal, { ...source, rawSha256: undefined }, { mode: "series", firstObservations: [1] });
  assert.ok(Object.is(projectQuarterSnapshot(snapshot).quarters[0].values[0], -0));
  assert.throws(() => serializeQuarterProjection(snapshot), /负零/);
});
