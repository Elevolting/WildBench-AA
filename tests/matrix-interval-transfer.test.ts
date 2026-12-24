import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultMatrixAppearance, readIntervalMatrixCodec, readMatrixFile, serializeIntervalMatrixCodec,
  serializeMatrixDraft, serializeMatrixFile, type IntervalMatrixCodec, type MatrixDraft,
} from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { normalizeDocument } from "../src/shared/work-items";
import type { ChartMeasure } from "../src/shared/charts/chart-spec";

function fixture(): IntervalMatrixCodec {
  const sourceMeasure: ChartMeasure = { label: "原时延", unit: "ms", format: "number", better: "lower", scale: "linear", reversed: true };
  return {
    intervalTransfer: {
      sourceMeasure,
      columnIds: { low: "lower", value: "estimate", high: "upper", samples: "n" },
      rankRanges: [{ rowId: "r-b", text: "并列 2（复评）" }, { rowId: "r-a", text: "2–4" }],
    },
    draft: {
      presetId: "custom-saved", rowIds: ["r-a", "r-b"], columnIds: ["n", "upper", "estimate", "lower"],
      weights: [0, 0, 0, 0], sortByWeighted: false, appearance: defaultMatrixAppearance,
      presentation: defaultMatrixPresentation("table"), artwork: { logos: [], entries: [] },
      spec: {
        kind: "matrix", title: "合成区间", description: "作者原话", source: "合成出处", referenceUrl: "#",
        measures: [
          { label: "样本数", role: "sample-count", format: "number", better: "higher", scale: "linear", reversed: false },
          { ...sourceMeasure, label: "高值", role: "uncertainty" }, sourceMeasure,
          { ...sourceMeasure, label: "低值", role: "uncertainty" },
        ],
        rows: [
          { name: "同名", provider: "合成", group: "合成", values: [0, 2, 0, -3] },
          { name: "同名", provider: "合成", group: "合成", values: [null, 13, 9, 8] },
        ],
      },
    },
  };
}

test("opt-in v3 retains exact interval fields by stable IDs across editable JSON roundtrips", () => {
  const payload = fixture();
  const original = JSON.stringify(payload);
  const text = serializeIntervalMatrixCodec(payload, true);
  assert.equal(JSON.parse(text).version, 3);
  const reopened = readIntervalMatrixCodec(text);
  assert.deepEqual(reopened.intervalTransfer.columnIds, payload.intervalTransfer.columnIds);
  assert.deepEqual(reopened.intervalTransfer.sourceMeasure, payload.intervalTransfer.sourceMeasure);
  const ranges = new Map(reopened.intervalTransfer.rankRanges.map(row => [row.rowId, row.text]));
  const fields = ["low", "value", "high", "samples"] as const;
  assert.deepEqual(reopened.draft.spec.rows.map((row, index) => {
    const id = reopened.draft.rowIds![index];
    return [id, ranges.get(id), ...fields.map(field =>
      row.values[reopened.draft.columnIds!.indexOf(reopened.intervalTransfer.columnIds[field])])];
  }), [["r-a", "2–4", -3, 0, 2, 0], ["r-b", "并列 2（复评）", 8, 9, 13, null]]);
  assert.equal(serializeIntervalMatrixCodec(reopened, true), text);
  const raw = serializeIntervalMatrixCodec(reopened);
  assert.equal(serializeIntervalMatrixCodec(readIntervalMatrixCodec(raw)), raw);
  assert.equal(JSON.stringify(payload), original);

  const moved = readIntervalMatrixCodec(serializeIntervalMatrixCodec({
    ...reopened, draft: { ...reopened.draft, rowIds: ["r-b", "r-a"],
      spec: { ...reopened.draft.spec, rows: [...reopened.draft.spec.rows].reverse() } },
  }));
  assert.deepEqual(moved.draft.rowIds, ["r-b", "r-a"]);
  assert.deepEqual(moved.intervalTransfer.rankRanges, reopened.intervalTransfer.rankRanges);
  assert.equal(moved.draft.spec.rows[0].values[0], null);
  assert.equal(moved.draft.spec.rows[1].values[0], 0);
});

test("ordinary import and work normalization fail closed; v1/v2 serializers keep their legacy bytes", () => {
  const payload = fixture();
  for (const fullFile of [true, false]) {
    const raw = serializeIntervalMatrixCodec(payload, fullFile);
    assert.throws(() => readMatrixFile(raw), /不支持区间矩阵/);
    assert.throws(() => normalizeDocument("matrix", raw), /不支持区间矩阵/);
    for (const version of [undefined, 1, 2]) {
      assert.throws(() => readMatrixFile(JSON.stringify({ ...JSON.parse(raw), version })), /不支持区间矩阵/);
    }
  }
  const v2: MatrixDraft = { ...payload.draft, publicMeasurements: [
    { rowId: "r-a", columnId: "estimate", dataset: "合成资料", datasetVersion: "v1",
      sourceUrl: "https://example.org/datasets/v1", handEdited: false },
  ] };
  for (const [version, draft] of [[1, payload.draft], [2, v2]] as const) {
    assert.equal(serializeMatrixDraft(draft), JSON.stringify({ version, ...draft }));
    const full = JSON.stringify({ type: "wildbench-matrix", version, ...draft, completeOnly: false }, null, 2);
    assert.equal(serializeMatrixFile(draft), full);
    const normalized = normalizeDocument("matrix", full);
    assert.equal(normalizeDocument("matrix", normalized), normalized);
    const oldWithUnknownField = JSON.parse(full);
    oldWithUnknownField.spec.rows[0].rankRange = "既有未知字段";
    assert.equal(normalizeDocument("matrix", JSON.stringify(oldWithUnknownField)), normalized);
    assert.throws(() => readIntervalMatrixCodec(full), /区间矩阵 v3/);
  }
});

test("v3 rejects mixed public provenance, malformed bindings and impossible numeric fields", () => {
  const payload = fixture();
  const raw = () => JSON.parse(serializeIntervalMatrixCodec(payload));
  assert.throws(() => serializeIntervalMatrixCodec({ ...payload, draft: { ...payload.draft, publicMeasurements: [] } }), /公开出处/);
  assert.throws(() => readIntervalMatrixCodec(JSON.stringify({ ...raw(), publicMeasurements: [] })), /公开出处/);
  assert.throws(() => readIntervalMatrixCodec(JSON.stringify({ ...raw(), intervalTransfer: undefined })), /区间矩阵 v3/);
  assert.throws(() => readIntervalMatrixCodec(serializeIntervalMatrixCodec(payload)
    .replace('"rankRanges":', '"rankRanges":[],"rankRanges":')), /重复字段/);
  const edits = [
    [(x: ReturnType<typeof raw>) => { x.intervalTransfer.columnIds.low = "estimate"; }, /不能重复/],
    [(x: ReturnType<typeof raw>) => { x.intervalTransfer.columnIds.low = "foreign"; }, /不存在的列/],
    [(x: ReturnType<typeof raw>) => { x.intervalTransfer.rankRanges[1].rowId = "r-a"; }, /重复的行标识/],
    [(x: ReturnType<typeof raw>) => { x.intervalTransfer.rankRanges[1].text = "甲".repeat(33); }, /无效文本/],
    [(x: ReturnType<typeof raw>) => { x.intervalTransfer.sourceMeasure.unknown = true; }, /指标/],
    [(x: ReturnType<typeof raw>) => { x.spec.measures[3].unit = "s"; }, /列的单位/],
    [(x: ReturnType<typeof raw>) => { x.spec.rows[0].values[0] = -1; }, /样本数/],
    [(x: ReturnType<typeof raw>) => { x.spec.rows[0].values[3] = 10; }, /次序/],
    [(x: ReturnType<typeof raw>) => { x.spec.rows[0].values[2] = null; }, /次序/],
    [(x: ReturnType<typeof raw>) => { x.weights[2] = 50; }, /加权评分/],
  ] as const;
  for (const [edit, failure] of edits) {
    const candidate = raw();
    edit(candidate);
    assert.throws(() => readIntervalMatrixCodec(JSON.stringify(candidate)), failure);
  }
});

test("v3 rejects an extra nested claim on both read and write instead of normalizing it away", () => {
  const payload = fixture();
  const wire = serializeIntervalMatrixCodec(payload, true);
  for (const text of ["2–4", "冲突的名次"]) {
    const raw = JSON.parse(wire);
    raw.spec.rows[0].rankRange = text;
    assert.throws(() => readIntervalMatrixCodec(JSON.stringify(raw)), /spec\.rows\[0\]\.rankRange/);
    const draft = { ...payload.draft, spec: { ...payload.draft.spec,
      rows: [{ ...payload.draft.spec.rows[0], rankRange: text }, payload.draft.spec.rows[1]] } };
    assert.throws(() => serializeIntervalMatrixCodec({ ...payload, draft }), /spec\.rows\[0\]\.rankRange/);
  }
  const raw = JSON.parse(wire);
  raw.appearance.posterSettings.lost = true;
  assert.throws(() => readIntervalMatrixCodec(JSON.stringify(raw)), /appearance\.posterSettings\.lost/);
  const draft = { ...payload.draft, appearance: { ...payload.draft.appearance,
    posterSettings: { ...payload.draft.appearance.posterSettings, lost: true } } };
  assert.throws(() => serializeIntervalMatrixCodec({ ...payload, draft }), /appearance\.posterSettings\.lost/);
});

test("v3 accepts added defaults and key order while rejecting escape-equivalent duplicate keys", () => {
  const wire = serializeIntervalMatrixCodec(fixture(), true);
  const raw = JSON.parse(wire);
  delete raw.appearance.participation;
  delete raw.appearance.posterSettings.showModelNames;
  raw.spec.rows[0] = Object.fromEntries(Object.entries(raw.spec.rows[0]).reverse());
  raw.intervalTransfer.rankRanges.reverse();
  assert.equal(serializeIntervalMatrixCodec(readIntervalMatrixCodec(JSON.stringify(raw)), true), wire);
  const duplicate = wire.replace('"rankRanges":', '"rank\\u0052anges":[],"rankRanges":');
  assert.notEqual(duplicate, wire);
  assert.throws(() => readIntervalMatrixCodec(duplicate), /重复字段/);
});
