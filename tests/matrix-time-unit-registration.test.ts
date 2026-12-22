import assert from "node:assert/strict";
import { test } from "node:test";
import { importMatrix } from "../src/backend/matrix-import";
import { framePresets, nativeMatrixFigureColumnKey } from "../src/shared/figure-frame";
import { withFigureFrame } from "../src/shared/figure-style";
import { registerMatrixTimeColumnUnit } from "../src/shared/matrix-column-unit";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixDraft, type MatrixDraft } from "../src/shared/matrix-document";
import { importedMatrixInfo } from "../src/shared/matrix-import";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { planMatrixRangeTimeConversion } from "../src/shared/matrix-range-unit";
import { normalizeDocument } from "../src/shared/work-items";

const time = "duration";
const rows = ["same-zero", "same-null", "hidden"];
const columns = ["result", time];

function fixture(preserveName = true): MatrixDraft {
  const { measures, rows: importedRows, weights } = importMatrix({rawText:
    "模型\t厂商\t分数\t" + (preserveName ? "延迟 (ms)" : "延迟") + "\n" +
    "同名\t合成甲\t0\t2500\n同名\t合成乙\t\t1250\n保留的隐藏行\t合成丙\t5\t0\n缺测行\t合成丁\t4\t"});
  const style = { key: nativeMatrixFigureColumnKey(time, measures[1])!, width: 196, alias: "单次耗时", digits: 3 };
  const frame = { ...framePresets[0].frame, rankColumns: [style], rankOrder: [style.key],
    layouts: {
      "9:16": { ...framePresets[0].frame, ratio: "9:16" as const, rankColumns: [{ ...style, width: 224 }] },
      "1:1": { ...framePresets[0].frame, ratio: "1:1" as const, rankOrder: [style.key] },
    } };
  const draft: MatrixDraft = {
    spec: { ...importedMatrixInfo, description: "作者原说明，必须保留",
      measures, rows: importedRows.map((row, i) => ({ ...row, sourceObservation: 11 + i,
        ...(i === 2 ? { hidden: true } : {}) })) },
    presetId: "synthetic", rowIds: [...rows, "missing-time"], columnIds: columns, weights, sortByWeighted: false,
    appearance: defaultMatrixAppearance, presentation: { ...defaultMatrixPresentation("table"),
      figureStyle: withFigureFrame(undefined, frame) },
    publicMeasurements: rows.slice(0, 2).map((rowId, i) => ({ rowId, columnId: time, dataset: "合成原记录",
      datasetVersion: "v1", sourceUrl: "https://example.com/measurements", handEdited: i === 1 })),
  };
  return readMatrixFile(serializeMatrixDraft(draft));
}

const selectTime = (draft: MatrixDraft) => draft.rowIds!.map(row => ({ row, column: time }));

test("TSV label does not register its parenthetic unit; explicit registration preserves raw values, names, stable ids and sources", () => {
  const draft = fixture(), before = serializeMatrixDraft(draft);
  assert.equal(draft.spec.measures[1].label, "延迟 (ms)");
  assert.equal(draft.spec.measures[1].better, "lower");
  assert.equal(draft.spec.measures[1].unit, undefined);
  assert.throws(() => registerMatrixTimeColumnUnit(draft, time, "s"), /指标名末尾的时间单位不一致/);
  const note = { ...draft, appearance: { ...draft.appearance, columnUnitLabels: {[time]: "原作者核对注记"} } };
  const registered = registerMatrixTimeColumnUnit(note, time, "ms");
  const exact = readMatrixFile(serializeMatrixDraft(registered));
  assert.equal(registered.spec.rows, draft.spec.rows);
  assert.equal(registered.appearance, note.appearance);
  assert.equal(registered.rowIds, draft.rowIds);
  assert.equal(registered.columnIds, draft.columnIds);
  assert.equal(registered.publicMeasurements, draft.publicMeasurements);
  assert.deepEqual(exact.publicMeasurements, draft.publicMeasurements);
  assert.deepEqual(exact.rowIds, draft.rowIds);
  assert.deepEqual(exact.columnIds, draft.columnIds);
  assert.deepEqual(exact.spec.rows, draft.spec.rows);
  assert.deepEqual(exact.spec.measures, [draft.spec.measures[0], {...draft.spec.measures[1], unit:"ms"}]);
  assert.equal(exact.spec.description, draft.spec.description);
  const frames = exact.presentation?.figureStyle?.frame;
  const key = nativeMatrixFigureColumnKey(time, exact.spec.measures[1]);
  assert.deepEqual(frames?.rankColumns?.map(c => [c.key,c.alias,c.width,c.digits]), [[key,"单次耗时",196,3]]);
  assert.equal(frames?.layouts?.["9:16"]?.rankColumns?.[0]?.key, key);
  assert.equal(frames?.layouts?.["9:16"]?.rankColumns?.[0]?.width, 224);
  assert.equal(Object.hasOwn(frames!.layouts!["9:16"]!, "rankOrder"), false);
  assert.deepEqual(frames?.layouts?.["1:1"]?.rankOrder, [key]);
  assert.equal(Object.hasOwn(frames!.layouts!["1:1"]!, "rankColumns"), false);
  assert.deepEqual(frames?.rankOrder, [key]);
  assert.equal(serializeMatrixDraft(draft), before);
  // An explicit source declaration cannot clear the existing conversion guard for authored text.
  assert.throws(() => planMatrixRangeTimeConversion(exact, selectTime(exact), "s"), /作者原话/);
});

test("approved registration enables an explicit seconds conversion; the undo payload restores the registered raw revision", () => {
  // The user removed the unit suffix in the normal name editor; registration never does this.
  const draft = fixture(false);
  const saved = (next: MatrixDraft) => normalizeDocument("matrix", serializeMatrixDraft(next));
  const v1 = saved(draft);
  assert.throws(() => planMatrixRangeTimeConversion(draft, selectTime(draft), "s"), /未识别单位/);
  const v2 = saved(registerMatrixTimeColumnUnit(draft, time, "ms"));
  const opened = readMatrixFile(v2);
  assert.deepEqual(opened.spec.rows.map(row => row.values), [[0,2500],[null,1250],[5,0],[4,null]]);
  assert.deepEqual(opened.publicMeasurements, draft.publicMeasurements);
  const v3 = saved(planMatrixRangeTimeConversion(opened, selectTime(opened), "s").next);
  const converted = readMatrixFile(v3);
  assert.deepEqual(converted.spec.rows.map(row => row.values), [[0,2.5],[null,1.25],[5,0],[4,null]]);
  assert.deepEqual(converted.rowIds, draft.rowIds);
  assert.deepEqual(converted.columnIds, draft.columnIds);
  assert.equal(converted.spec.measures[1].unit, "s");
  assert.deepEqual(converted.publicMeasurements, draft.publicMeasurements?.map(item => ({...item,handEdited:true})));
  assert.equal(saved(readMatrixFile(v2)), v2);
  assert.deepEqual(readMatrixFile(v2).spec.rows, draft.spec.rows);
  assert.deepEqual(readMatrixFile(v2).publicMeasurements, draft.publicMeasurements);
  assert.equal(saved(readMatrixFile(v1)), v1);
  assert.equal(readMatrixFile(v1).spec.measures[1].unit, undefined);
});

test("registration refuses existing or unknown units and nonordinary, unbound or dependent columns", () => {
  const draft = fixture(false);
  const adjust = (patch: Partial<MatrixDraft["spec"]["measures"][0]>) => ({ ...draft,
    spec: { ...draft.spec, measures: [draft.spec.measures[0], {...draft.spec.measures[1], ...patch}] } });
  for (const sourceUnit of ["s","USD/task","custom"]) {
    assert.throws(() => registerMatrixTimeColumnUnit(adjust({unit: sourceUnit}), time, "ms"), /已有登记单位/);
  }
  for (const patch of [{format:"date"}, {format:"percent"}, {format:"usd"}, {scale:"log"}, {role:"sample-count"},
    {role:"uncertainty"}, {comparisonGroup:"同组比较"}, {componentOf:"总量"}] as const) {
    assert.throws(() => registerMatrixTimeColumnUnit(adjust(patch), time, "ms"), /独立的线性时间数值列/);
  }
  assert.throws(() => registerMatrixTimeColumnUnit(draft, time, "小时"), /请明确选择/);
  assert.throws(() => registerMatrixTimeColumnUnit(draft, "other", "ms"), /原行列标识/);
  assert.throws(() => registerMatrixTimeColumnUnit({...draft, columnIds:[time,time]}, time, "ms"), /原行列标识/);
  assert.throws(() => registerMatrixTimeColumnUnit({...draft, spec:{...draft.spec,kind:"baseline"}}, time, "ms"), /专用作品/);
  assert.throws(() => registerMatrixTimeColumnUnit({...draft, boxTransfer:{} as NonNullable<MatrixDraft["boxTransfer"]>}, time, "ms"), /专用作品/);
  assert.throws(() => registerMatrixTimeColumnUnit({...draft, intervalTransfer:{} as NonNullable<MatrixDraft["intervalTransfer"]>}, time, "ms"), /专用作品/);
});
