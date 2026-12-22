import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { calibrationPlotSeries } from "../src/app/builder/chart-library/xy-calibration-series";
import { exportCalibrationDerivedJson } from "../src/app/builder/studio/_matrix/studio-calibration-panel-model";
import { readChartDocument } from "../src/shared/charts/chart-document";
import { createCalibrationSnapshot, projectCalibrationSnapshot, serializeCalibrationSnapshot } from "../src/shared/charts/calibration-snapshot";

const title = "合成多系列校准";
const axis = { label: "原比例", format: "percent", scale: "linear", better: "higher", reversed: false };
const variants = [
  { name: "同名", provider: "合成甲", series: "共用曲线" },
  { name: "同名", provider: "合成乙", series: "共用曲线" },
  { name: "另一名", provider: "合成甲", series: "共用曲线" },
  { name: "不相干", provider: "合成丙", series: "共用曲线 · 同名（合成甲）" },
];
const source = JSON.stringify({ kind: "calibration", title, description: "保留原作者说明", source: "合成", referenceUrl: "#",
  x: axis, y: axis, calibrationObservations: variants.flatMap((model, index) =>
    [0.25, 0.75].flatMap(confidence => Array.from({ length: 20 }, (_, i) => ({
      ...model, benchmark: "基准", confidence, correct: i < 5 * index,
    })))) });
const scope = { library: "synthetic-private-calibration-library", id: "synthetic-private-calibration-chart",
  rawSha256: createHash("sha256").update(source).digest("hex"), version: 1 };
const choice = { mode: "series" as const, firstObservations: [1, 41, 81, 121] };

test("the four independent calibration populations have distinct stable plot identities and keep their own bins", () => {
  const snapshot = createCalibrationSnapshot(source, scope, choice);
  const before = serializeCalibrationSnapshot(snapshot), derived = projectCalibrationSnapshot(snapshot);
  const publicBefore = exportCalibrationDerivedJson(derived);
  const { points } = derived.spec, { key, labels } = calibrationPlotSeries(points);
  assert.equal(points.length, 8);
  const identities = variants.map(model => key({ ...model, x: 25, y: 0 }));
  assert.equal(new Set(identities).size, 4);
  assert.deepEqual([...labels.keys()].sort(), [...identities].sort());
  assert.equal(new Set(labels.values()).size, 4);
  assert.equal(labels.get(identities[3]), variants[3].series);
  assert.match(labels.get(identities[0])!, /同名（合成甲）/);
  assert.match(labels.get(identities[1])!, /同名（合成乙）/);
  assert.match(labels.get(identities[2])!, /另一名（合成甲）/);
  for (const [index, id] of identities.entries()) {
    assert.deepEqual(points.filter(point => key(point) === id).map(({ x, y, samples }) => [x, y, samples]),
      [[25, index * 25, 20], [75, index * 25, 20]]);
  }
  assert.deepEqual(calibrationPlotSeries([...points].reverse()).labels, labels);
  const lone = points.filter(point => key(point) === identities[0]);
  assert.deepEqual([...calibrationPlotSeries(lone).labels.entries()], [[identities[0], variants[0].series]]);
  assert.equal(serializeCalibrationSnapshot(snapshot), before);
  assert.equal(exportCalibrationDerivedJson(projectCalibrationSnapshot(snapshot)), publicBefore);
  const publicRead = readChartDocument(publicBefore).spec;
  assert.equal(publicRead.kind, "calibration");
  if (publicRead.kind !== "calibration") throw new Error("fixture");
  assert.equal(publicRead.calibrationObservations, undefined);
  assert.deepEqual(publicRead.points.map(({ series }) => series), points.map(({ series }) => series));
  for (const privateValue of [scope.library, scope.id, " · 身份 "]) assert.ok(!publicBefore.includes(privateValue));
});
