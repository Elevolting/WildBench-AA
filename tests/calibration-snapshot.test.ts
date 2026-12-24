import assert from "node:assert/strict";
import { test } from "node:test";
import { calibrationPoints } from "../src/shared/charts/aggregate-series";
import { defaultChartAppearance, readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import type { CalibrationObservation } from "../src/shared/charts/chart-spec";
import { readCalibrationChoice, readNativeCalibrationSource } from "../src/shared/charts/calibration-snapshot-source";
import { assertCalibrationSnapshotSource, assertCalibrationSnapshotUpdate, calibrationSnapshotLimit,
  createCalibrationSnapshot, projectCalibrationSnapshot, readCalibrationSnapshot, serializeCalibrationSnapshot } from "../src/shared/charts/calibration-snapshot";
import { readMatrixFile } from "../src/shared/matrix-document";
import { readPortable } from "../src/shared/work-items";

const source = { library: "private-calibration-library", id: "private-calibration-source", version: 7 };
const axes = { x: { label: "原置信度", unit: "%", format: "percent", scale: "linear", better: "higher", reversed: false },
  y: { label: "原实际正确率", unit: "%", format: "percent", scale: "linear", better: "higher", reversed: false } };
const common = { name: "同名", provider: "同厂", series: "系列甲", benchmark: "基准甲" };
const observed = (confidence: number, correct: boolean | null, other?: Partial<CalibrationObservation>) =>
  ({ ...common, confidence, correct, ...other });
const rows = [
  observed(0, true), observed(.08, false, { benchmark: "基准乙" }),
  observed(0, null), observed(.08, false, { benchmark: "基准乙" }),
  ...Array.from({ length: 17 }, () => observed(0, true)),
  ...Array.from({ length: 19 }, () => observed(.1, true)), observed(.1, null),
  ...Array.from({ length: 20 }, () => observed(0, false, { series: "系列乙" })),
  ...Array.from({ length: 20 }, () => observed(1, false, { provider: "另厂" })),
];
const chart = { kind: "calibration", title: "合成校准", description: "作者原话", source: "合成答题", referenceUrl: "#", ...axes };
const raw = JSON.stringify({ ...chart, calibrationObservations: rows, points: calibrationPoints(rows) });
const chooseSeries = { mode: "series", firstObservations: [1] } as const;
const chooseBenchmark = { mode: "benchmarks", firstObservations: [2] } as const;
const layout = (text = raw, version = source.version, trashed = false) => ({
  id: source.id, version, trashed, body: { id: source.id, kind: "chart", document: text },
});

test("whole calibration series preserve original rows and arm-specific reject status, only emit equal-benchmark qualifying bins", () => {
  const sourceRoster = readNativeCalibrationSource(raw);
  assert.deepEqual(sourceRoster.roster.series.map(row => [row.name, row.provider, row.series, row.firstObservation, row.total]),
    [["同名", "同厂", "系列甲", 1, 41], ["同名", "同厂", "系列乙", 42, 20], ["同名", "另厂", "系列甲", 62, 20]]);
  const snapshot = createCalibrationSnapshot(raw, source, chooseSeries);
  assert.equal(snapshot.origin.sourceCount, 81);
  assert.deepEqual(snapshot.origin.cohorts, [
    { firstObservation: 1, seriesFirstObservation: 1, count: 39 },
    { firstObservation: 2, seriesFirstObservation: 1, count: 2 },
  ]);
  const saved = serializeCalibrationSnapshot(snapshot);
  const opened = readCalibrationSnapshot(saved);
  assert.deepEqual(opened, snapshot);
  assert.equal(serializeCalibrationSnapshot(opened), saved);
  assert.deepEqual(opened.observations.slice(0, 4).map(row =>
    [row.rowId, row.sourceOrdinal, row.series, row.benchmark, row.captured.confidence, row.captured.correct]), [
    ["calibration-observation-1", 1, "系列甲", "基准甲", 0, true], ["calibration-observation-2", 2, "系列甲", "基准乙", .08, false],
    ["calibration-observation-3", 3, "系列甲", "基准甲", 0, null], ["calibration-observation-4", 4, "系列甲", "基准乙", .08, false],
  ]);
  assert.deepEqual(opened.observations.map(row => row.sourceOrdinal), Array.from({ length: 41 }, (_, i) => i + 1));
  const visual = projectCalibrationSnapshot(opened);
  assert.equal(visual.answered, 39);
  assert.equal(visual.refused, 2);
  assert.equal(visual.hasDisplayBins, true);
  assert.deepEqual(visual.spec.points, [{ name: "同名", provider: "同厂", series: "系列甲", x: 4, y: 50, samples: 20 }]);
  // 18 correct of 20 does not produce 90%: benchmark groups are equal weighted.
  // The separate bin of 19 answered plus one refusal does not appear.
  assert.equal(visual.spec.x.unit, "%");
  const ordinary = serializeChartDocument({ spec: visual.spec, appearance: defaultChartAppearance });
  assert.deepEqual((readChartDocument(ordinary).spec as typeof visual.spec).points, [{
    ...visual.spec.points[0], order: undefined, breakBefore: undefined,
  }]);
  for (const key of [source.library, source.id, "calibrationObservations", "benchmark", "captured", "sourceOrdinal", "calibration-observation"]) {
    assert.equal(ordinary.includes(key), false, key);
  }
});

test("full benchmark cohort uses the global original first row, not a same-name series, and low counts remain raw-only", () => {
  const binless = createCalibrationSnapshot(raw, source, chooseBenchmark);
  assert.deepEqual(binless.observations.map(row => [row.sourceOrdinal, row.benchmark]), [[2, "基准乙"], [4, "基准乙"]]);
  assert.deepEqual(binless.origin.cohorts, [{ firstObservation: 2, seriesFirstObservation: 1, count: 2 }]);
  assert.equal(projectCalibrationSnapshot(binless).hasDisplayBins, false);
  assert.deepEqual(projectCalibrationSnapshot(binless).spec.points, []);
  const other = createCalibrationSnapshot(raw, source, { mode: "series", firstObservations: [62] });
  assert.deepEqual(projectCalibrationSnapshot(other).spec.points,
    [{ name: "同名", provider: "另厂", series: "系列甲", x: 100, y: 0, samples: 20 }]);
  assert.throws(() => createCalibrationSnapshot(raw, source, { mode: "series", firstObservations: [2] }), /所选原系列/);
  assert.throws(() => createCalibrationSnapshot(raw, source, { mode: "benchmarks", firstObservations: [3] }), /完整基准队列/);
  assert.throws(() => readCalibrationChoice({ mode: "benchmarks", firstObservations: [2, 2] }), /原序排列/);
  assert.throws(() => readCalibrationChoice({ mode: "series", firstObservations: [42, 1] }), /原序排列/);
  const chose = createCalibrationSnapshot(raw, source, { mode: "benchmarks", firstObservations: [1, 2] });
  assert.deepEqual(chose.observations, createCalibrationSnapshot(raw, source, chooseSeries).observations);
});

test("a private snapshot and lossy upstream claims fail ordinary readers; work proof rebuilds against the actual live source", () => {
  const snapshot = createCalibrationSnapshot(raw, source, chooseSeries), saved = serializeCalibrationSnapshot(snapshot);
  assert.equal("kind" in JSON.parse(saved), false);
  assert.throws(() => readChartDocument(saved), /kind/);
  assert.throws(() => readMatrixFile(saved), /不是 WildBench 矩阵作品/);
  for (const kind of ["chart", "matrix"]) assert.throws(() => readPortable(JSON.stringify({
    id: "calibration-private", version: 1, body: { id: "calibration-private", kind, document: saved },
  })), /kind|不是 WildBench/);

  const oldAggregates = JSON.stringify({ ...chart, points: calibrationPoints(rows) });
  assert.equal(readChartDocument(oldAggregates).spec.kind, "calibration");
  assert.throws(() => createCalibrationSnapshot(oldAggregates, source, chooseSeries), /不能反推/);
  const staleCache = JSON.parse(raw);
  staleCache.points[0].samples++;
  assert.throws(() => createCalibrationSnapshot(JSON.stringify(staleCache), source, chooseSeries), /派生分箱.*不一致/);
  const withExtra = JSON.parse(raw);
  withExtra.calibrationObservations[0].groundTruth = "unknown";
  assert.throws(() => createCalibrationSnapshot(JSON.stringify(withExtra), source, chooseSeries), /无法完整辨认/);
  const duplicate = raw.replace('"correct":true', '"corr\\u0065ct":null,"correct":true');
  assert.notEqual(duplicate, raw);
  assert.throws(() => createCalibrationSnapshot(duplicate, source, chooseSeries), /重复字段/);
  const negativeZero = raw.replace('"confidence":0,', '"confidence":-0,');
  assert.throws(() => createCalibrationSnapshot(negativeZero, source, chooseSeries), /负零/);

  assert.doesNotThrow(() => assertCalibrationSnapshotSource(snapshot, source.library, layout()));
  assert.throws(() => assertCalibrationSnapshotSource(snapshot, "different", layout()), /来源|工作库/);
  assert.throws(() => assertCalibrationSnapshotSource(snapshot, source.library, layout(raw, 8)), /活动版本/);
  assert.throws(() => assertCalibrationSnapshotSource(snapshot, source.library, layout(raw, 7, true)), /活动版本/);
  assert.throws(() => assertCalibrationSnapshotSource(snapshot, source.library, layout(oldAggregates)), /不核准/);

  const partial = structuredClone(snapshot);
  const removed = partial.observations.splice(2, 1)[0]; // Drop a refusal, while keeping every derived point.
  assert.equal(removed.captured.correct, null);
  partial.origin.cohorts[0].count--;
  assert.doesNotThrow(() => serializeCalibrationSnapshot(partial)); // A syntactically valid file does not prove completeness.
  assert.deepEqual(projectCalibrationSnapshot(partial).spec.points, projectCalibrationSnapshot(snapshot).spec.points);
  assert.throws(() => assertCalibrationSnapshotSource(partial, source.library, layout()), /完整数量/);
});

test("correction is private and keeps authentic originals while projections legitimately recompute", () => {
  const first = createCalibrationSnapshot(raw, source, chooseSeries);
  const changed = structuredClone(first);
  changed.observations[0].current = { confidence: 0, correct: null };
  assert.doesNotThrow(() => assertCalibrationSnapshotUpdate(first, changed));
  const next = readCalibrationSnapshot(serializeCalibrationSnapshot(changed));
  assert.deepEqual(next.observations[0].captured, { confidence: 0, correct: true });
  assert.deepEqual(next.observations[0].current, { confidence: 0, correct: null });
  assert.equal(projectCalibrationSnapshot(next).hasDisplayBins, false);
  assert.throws(() => assertCalibrationSnapshotSource(next, source.library, layout()), /与原校准队列不一致/);
  const rebound = structuredClone(first);
  rebound.observations[0].captured.correct = false;
  assert.throws(() => assertCalibrationSnapshotUpdate(first, rebound), /不能更改/);
  const swapped = structuredClone(first);
  [swapped.observations[0], swapped.observations[1]] = [swapped.observations[1], swapped.observations[0]];
  assert.throws(() => serializeCalibrationSnapshot(swapped), /原序/);
  const corrupted: unknown = JSON.parse(serializeCalibrationSnapshot(first).replace('"correct": true', '"correct": 0'));
  assert.throws(() => readCalibrationSnapshot(JSON.stringify(corrupted)), /结果须为/);
});

test("oversized selections refuse the entire cohort instead of quietly dropping answers", () => {
  const oversize = JSON.stringify({ ...chart, calibrationObservations: Array.from({ length: calibrationSnapshotLimit + 1 },
    () => observed(.5, false)) });
  assert.throws(() => createCalibrationSnapshot(oversize, source, chooseSeries), /不会抽样/);
  const wide = { name: "名".repeat(120), provider: "厂".repeat(60), series: "系".repeat(90), benchmark: "基".repeat(90) };
  const wideCohort = JSON.stringify({ ...chart, calibrationObservations: Array.from({ length: 2000 },
    () => observed(.2, null, wide)) });
  assert.throws(() => createCalibrationSnapshot(wideCohort, source, chooseSeries), /大小上限.*未截取/);
});
