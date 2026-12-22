import assert from "node:assert/strict";
import { test } from "node:test";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import { planTimelineSnapshotCodec, readTimelineSnapshotCodec, serializeTimelineSnapshotCodec, timelineSnapshotUtc } from "../src/shared/matrix-timeline-snapshot";
import { normalizeDocument, readPortable } from "../src/shared/work-items";

const clockA = Date.UTC(2026, 11, 20);
const clockB = clockA + 3600000;
const clockC = clockB + 3600000;
const ownStamp = "作者原句（包括自己写的原值快照（UTC）：不是系统注记）";
const author = ownStamp + "测".repeat(380 - ownStamp.length);
const stable = (dimension: string, index: number) => dimension + "-timeline-" + index;
function sample(kind: "line" | "step") {
  const base = { name: "同名", provider: "同厂" };
  return { kind, title: "作者原题", description: author, source: "原出处", referenceUrl: "#",
    x: { label: "原 UTC 日期", format: "date", scale: "linear", better: "higher", reversed: false },
    y: { label: "原延迟", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
    points: [{ ...base, series: "甲", x: clockA, y: 11 },
      { ...base, series: "乙", x: clockB, y: 4 },
      { ...base, series: "甲", x: clockB, y: 0 },
      { ...base, series: "丙", x: clockC, y: 7 }],
  };
}

test("separate timeline codec round-trips a full 380-char author caption, exact UTC, stable series, zero and missing", () => {
  for (const kind of ["line", "step"] as const) {
    const observation = sample(kind);
    const raw = JSON.stringify(observation, null, 2);
    assert.equal(observation.description.length, 380);
    const prepared = planTimelineSnapshotCodec(raw, clockB, stable);
    const file = serializeTimelineSnapshotCodec(prepared);
    const reopened = readTimelineSnapshotCodec(file);
    assert.deepEqual(reopened, prepared);
    assert.equal(reopened.draft.spec.description, author);
    assert.equal(timelineSnapshotUtc(reopened.capture), "2026-12-20T01:00:00.000Z");
    assert.deepEqual([reopened.capture.sourceKind, reopened.capture.dateAxis, reopened.draft.spec.measures[0]],
      [kind, observation.x, observation.y]);
    assert.deepEqual(reopened.draft.rowIds, ["row-timeline-0", "row-timeline-1", "row-timeline-3"]);
    assert.deepEqual(reopened.draft.spec.rows.map(row => [row.name, row.provider, row.group, row.sourceObservation, row.values]),
      [["同名", "同厂", "甲", 3, [0]], ["同名", "同厂", "乙", 2, [4]], ["同名", "同厂", "丙", undefined, [null]]]);
    assert.deepEqual(reopened.capture.rows.map(row => [row.firstObservation, row.sourceObservation, row.originalValue]),
      [[1, 3, 0], [2, 2, 4], [4, null, null]]);
    assert.deepEqual(planTimelineSnapshotCodec(raw, clockC, stable).draft.rowIds, reopened.draft.rowIds);
    assert.throws(() => planTimelineSnapshotCodec(raw, clockB + 1, stable), /不能插值或沿用前值/);
    assert.equal(JSON.stringify(observation, null, 2), raw);
    assert.equal(serializeTimelineSnapshotCodec(reopened), file);
  }
});

test("older ordinary Matrix and portable entry readers reject the envelope, not reinterpret the author marker", () => {
  const plan = planTimelineSnapshotCodec(JSON.stringify(sample("line")), clockB, stable);
  const file = serializeTimelineSnapshotCodec(plan);
  assert.throws(() => readMatrixFile(file), /不是 WildBench 矩阵作品/);
  assert.throws(() => normalizeDocument("matrix", file), /不是 WildBench 矩阵作品/);
  const item = { id: "old-portable", version: 1, body: { id: "old-portable", kind: "matrix", document: file } };
  assert.throws(() => readPortable(JSON.stringify(item)), /不是 WildBench 矩阵作品/);
  // Existing historical author text is not parsed for timestamp-looking phrases.
  assert.equal(readMatrixFile(serializeMatrixFile(plan.draft)).spec.description, author);
});

test("source IDs survive reorder; bad mappings, unknown fields and duplicate escaped keys fail closed", () => {
  const plan = planTimelineSnapshotCodec(JSON.stringify(sample("line")), clockB, stable);
  const reordered = structuredClone(plan);
  reordered.draft.rowIds!.reverse();
  reordered.draft.spec.rows.reverse();
  reordered.draft.spec.rows[1].values[0] = 5; // Current editing never rewrites the recorded raw observation.
  const reread = readTimelineSnapshotCodec(serializeTimelineSnapshotCodec(reordered));
  assert.deepEqual(reread.capture, plan.capture);
  assert.equal(reread.draft.spec.rows[1].values[0], 5);
  assert.equal(reread.capture.rows[1].originalValue, 4);
  const file = serializeTimelineSnapshotCodec(plan);
  const forged = JSON.parse(file);
  forged.capture.rows[0].rowId = forged.capture.rows[1].rowId;
  assert.throws(() => readTimelineSnapshotCodec(JSON.stringify(forged)), /一一对应/);
  const unknown = JSON.parse(file);
  unknown.draft.spec.extraNote = "不应被旧普通草案丢弃";
  assert.throws(() => readTimelineSnapshotCodec(JSON.stringify(unknown)), /不得丢失字段/);
  const duplicate = file.replace('"utcEpochMs":', '"utcEpochM\\u0073":0,"utcEpochMs":');
  assert.throws(() => readTimelineSnapshotCodec(duplicate), /重复字段/);
  const wrongMissing = JSON.parse(file);
  wrongMissing.capture.rows[2].originalValue = 0;
  assert.throws(() => readTimelineSnapshotCodec(JSON.stringify(wrongMissing)), /未测记录/);
});
