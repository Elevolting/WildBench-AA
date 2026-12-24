import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultChartAppearance, readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { assertProtectedIntervalUpdate, createProtectedIntervalDocument, projectPublicIntervalDocument, readProtectedIntervalDocument,
  serializeProtectedIntervalDocument, type ProtectedIntervalDocument } from "../src/shared/charts/protected-interval-document";
import { figurePresets } from "../src/shared/figure-style";
import { normalizeDocument } from "../src/shared/work-items";

const origin = { library: "private-interval-library", id: "private-matrix-work", version: 5 };

function source() {
  const native = readChartSpec(JSON.stringify({
    kind: "interval", title: "合成区间", description: "作者原文", source: "作者出处", referenceUrl: "#",
    measure: { label: "甲".repeat(60), unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
    rows: [
      { name: "同名", provider: "同厂", low: -2, value: 0, high: 2, samples: 0, rankRange: "并列 2–4" },
      { name: "同名", provider: "同厂", low: 1, value: 2, high: 8, samples: null, rankRange: "第5-7（开放）" },
    ],
  }));
  if (native.kind !== "interval") throw new Error("fixture");
  const { payload } = planEditableIntervalMatrixCopy(native, undefined, (kind, i) => kind + "-interval-synthetic-" + i);
  payload.draft.spec.rows = payload.draft.spec.rows.map((row, i) => ({ ...row, group: i === 0 ? "原组甲" : "原组乙", publicApi: i === 0 ? false : null }));
  return { ...payload.draft, intervalTransfer: payload.intervalTransfer };
}

function both() {
  return createProtectedIntervalDocument(source(), origin, ["row-interval-synthetic-1", "row-interval-synthetic-0"],
    { ...defaultChartAppearance, theme: "dark", showRegisteredAxisUnits: true });
}

test("private interval reconstructs ranks by durable row tag, permits reordering and exact 0 versus null edits", () => {
  const original = both(), moved = structuredClone(original);
  moved.document.spec.title = "合成改题";
  moved.document.spec.rows.reverse();
  moved.document.spec.rows[0].value.value = 3;
  assert.equal("rankRange" in moved.document.spec.rows[0].value, false);
  assert.doesNotThrow(() => assertProtectedIntervalUpdate(original, moved));
  const bytes = serializeProtectedIntervalDocument(moved), reopened = readProtectedIntervalDocument(bytes);
  assert.deepEqual(reopened, moved);
  assert.equal(serializeProtectedIntervalDocument(reopened), bytes);
  const visual = projectPublicIntervalDocument(reopened);
  assert.deepEqual(visual.spec.rows, [
    { name: "同名", provider: "同厂", low: 1, value: 3, high: 8, samples: null, rankRange: "第5-7（开放）" },
    { name: "同名", provider: "同厂", low: -2, value: 0, high: 2, samples: 0, rankRange: "并列 2–4" },
  ]);
  const byTag = new Map(reopened.privateOrigin.rows.map(row => [row.targetRowId, row]));
  assert.deepEqual(reopened.document.spec.rows.map(({ targetRowId }) => {
    const x = byTag.get(targetRowId)!; return [targetRowId, x.sourceRowId, x.sourceObservation, x.group, x.publicApi];
  }), [
    ["interval-row-2", "row-interval-synthetic-1", 2, "原组乙", null],
    ["interval-row-1", "row-interval-synthetic-0", 1, "原组甲", false],
  ]);
  moved.document.spec.rows[0].value.samples = 0;
  moved.document.spec.rows[1].value.samples = null;
  assert.doesNotThrow(() => assertProtectedIntervalUpdate(reopened, moved));
  const edited = projectPublicIntervalDocument(readProtectedIntervalDocument(serializeProtectedIntervalDocument(moved)));
  assert.deepEqual(edited.spec.rows.map(row => row.samples), [0, null]);
  assert.equal(edited.spec.measure.label, "甲".repeat(60));
  assert.equal(edited.spec.measure.unit, "ms");
  assert.equal(edited.appearance.showRegisteredAxisUnits, true);
});

test("new private interval envelope and flattened reserved fields fail the ordinary reader; visual JSON is only native data", () => {
  const raw = serializeProtectedIntervalDocument(both());
  assert.equal("kind" in JSON.parse(raw), false);
  assert.throws(() => readChartDocument(raw), /kind/);
  assert.throws(() => normalizeDocument("chart", raw), /kind/);
  const visual = projectPublicIntervalDocument(readProtectedIntervalDocument(raw));
  const portable = serializeChartDocument(visual);
  assert.deepEqual(readChartDocument(portable), visual);
  assert.throws(() => readProtectedIntervalDocument(portable), /私有区间草案/);
  const flat = JSON.parse(portable);
  for (const withField of [
    { ...flat, type: "wildbench-protected-interval" }, { ...flat, intervalMatrixOrigin: both().privateOrigin },
    { ...flat, privateOrigin: both().privateOrigin }, { ...flat, measure: { ...flat.measure, sourceColumns: ["private-col"] } },
    { ...flat, rows: [{ ...flat.rows[0], originalRankRange: "附加冲突" }, flat.rows[1]] },
    { ...flat, rows: [{ ...flat.rows[0], targetRowId: "interval-row-1" }, flat.rows[1]] },
  ]) assert.throws(() => readChartDocument(JSON.stringify(withField)), /受保护区间/);
  for (const secret of ["privateOrigin", "targetRowId", "sourceRowId", "originalRankRange", origin.library, origin.id,
    "interval-row-1", "row-interval-synthetic-0", ...Object.values(both().privateOrigin.sourceColumns)]) {
    assert.equal(portable.includes(secret), false, secret);
  }
  assert.ok(portable.includes("并列 2–4") && portable.includes("第5-7（开放）"));
});

test("protected interval rejects silent raw loss and dangling mappings but a prior revision proves immutable rank and source", () => {
  const original = both(), wire = serializeProtectedIntervalDocument(original);
  const reject = (edit: (document: ProtectedIntervalDocument) => void, issue: RegExp) => {
    const changed = structuredClone(original);
    edit(changed);
    assert.throws(() => readProtectedIntervalDocument(JSON.stringify(changed)), issue);
    assert.throws(() => serializeProtectedIntervalDocument(changed), issue);
  };
  reject(w => { Object.assign(w.document.spec.rows[0].value, { rankRange: "不要两份" }); }, /未知字段/);
  reject(w => { w.privateOrigin.sourceColumns.low = w.privateOrigin.sourceColumns.value; }, /来源列不能重复/);
  reject(w => { w.privateOrigin.rows[0].targetRowId = "dangling-row"; }, /一一对应/);
  reject(w => { w.document.spec.rows[1].targetRowId = w.document.spec.rows[0].targetRowId; }, /目标行.*重复/);
  reject(w => { w.privateOrigin.rows[1].sourceRowId = w.privateOrigin.rows[0].sourceRowId; }, /一一对应/);
  reject(w => { w.privateOrigin.rows[0].originalRankRange = ""; }, /原名次区间/);
  reject(w => { w.document.spec.rows[0].value.samples = -1; }, /samples.*非负整数/);
  reject(w => { w.document.spec.rows[0].value.value = 5; }, /低值.*高值/);
  reject(w => { w.document.spec.measure.format = "date"; }, /数值轴/);
  const malformed = structuredClone(original);
  malformed.document.spec.rows[1].value.samples = Number.POSITIVE_INFINITY;
  assert.throws(() => serializeProtectedIntervalDocument(malformed), /非有限数/);
  const duplicate = wire.replace('"samples": 0', '"sam\\u0070les": null, "samples": 0');
  assert.notEqual(duplicate, wire);
  assert.throws(() => readProtectedIntervalDocument(duplicate), /重复字段/);
  assert.throws(() => createProtectedIntervalDocument(source(), origin, ["row-interval-synthetic-0"], {
    ...defaultChartAppearance, figureStyle: { ...figurePresets[0].style,
      rowColors: [{ id: "row-interval-synthetic-0", color: "#123456" }] },
  }), /外观覆盖/);

  const rebind = structuredClone(original);
  [rebind.privateOrigin.rows[0].sourceRowId, rebind.privateOrigin.rows[1].sourceRowId] =
    [rebind.privateOrigin.rows[1].sourceRowId, rebind.privateOrigin.rows[0].sourceRowId];
  const rank = structuredClone(original);
  rank.privateOrigin.rows[0].originalRankRange = "篡改原名次";
  for (const changed of [rebind, rank]) {
    assert.doesNotThrow(() => readProtectedIntervalDocument(serializeProtectedIntervalDocument(changed)));
    assert.throws(() => assertProtectedIntervalUpdate(original, changed), /不能改绑/);
  }
  const axis = structuredClone(original);
  axis.document.spec.measure.unit = "s";
  assert.throws(() => assertProtectedIntervalUpdate(original, axis), /原轴/);
  const renamed = structuredClone(original);
  renamed.document.spec.rows[0].value.name = "非原名";
  assert.throws(() => assertProtectedIntervalUpdate(original, renamed), /原行身份/);
});

test("protected public interval exposes its registered unit without changing private persisted appearance", () => {
  const document = both();
  delete document.document.appearance.showRegisteredAxisUnits;
  const raw = serializeProtectedIntervalDocument(document);
  const projected = projectPublicIntervalDocument(readProtectedIntervalDocument(raw));
  assert.equal(projected.appearance.showRegisteredAxisUnits, true);
  assert.equal(projected.spec.measure.unit, "ms");
  assert.equal(serializeProtectedIntervalDocument(document), raw);
  assert.equal(document.document.appearance.showRegisteredAxisUnits, undefined);
  assert.deepEqual(readChartDocument(serializeChartDocument(projected)), projected);
});
