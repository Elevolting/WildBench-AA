import assert from "node:assert/strict";
import { test } from "node:test";
import { projectProtectedIntervalToGallery } from "../src/shared/charts/matrix-interval-projection";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import type { IntervalChartSpec } from "../src/shared/charts/chart-spec";
import { readStudioIntervalMatrix, prepareStudioIntervalMatrix } from "../src/app/builder/studio/_matrix/studio-interval-work";

const native: IntervalChartSpec = {
  kind: "interval", title: "合成区间", description: "作者原句", source: "合成出处", referenceUrl: "#",
  measure: { label: "延".repeat(50), unit: "ms", format: "number", better: "lower", scale: "linear", reversed: true },
  rows: [
    {name:"同名", provider:"合成", low:-2, value:0, high:2, samples:0, rankRange:"并列 2–4"},
    {name:"同名", provider:"合成", low:1, value:2, high:8, samples:null, rankRange:"第5-7（开放）"},
  ],
};
const origin = {library:"synthetic-library",id:"synthetic-matrix",version:3};
const identity = (dimension: "row" | "column", index: number) => dimension+"-stable-"+index;
function fixture() {
  const {payload} = planEditableIntervalMatrixCopy(native, undefined, identity);
  return readStudioIntervalMatrix(prepareStudioIntervalMatrix({ ...payload.draft, intervalTransfer: payload.intervalTransfer }).raw);
}

test("actual private v3 codec to native interval follows stable role and row mapping, never column labels", () => {
  const draft=fixture();
  draft.rowIds!.reverse(); draft.columnIds!.reverse(); draft.spec.measures.reverse(); draft.spec.rows.reverse();
  draft.spec.rows.forEach(row=>row.values.reverse());
  const out=projectProtectedIntervalToGallery(draft,origin,["row-stable-0","row-stable-1"]);
  assert.deepEqual(out.spec.measure,native.measure);
  assert.deepEqual(out.spec.rows,[native.rows[1],native.rows[0]]);
  assert.deepEqual(out.provenance.rows.map(row=>[row.sourceRowId,row.originalRankRange]),[
    ["row-stable-1","第5-7（开放）"],["row-stable-0","并列 2–4"],
  ]);
  assert.ok(!JSON.stringify(out.spec).includes(origin.id));
  assert.ok(!JSON.stringify(out.spec).includes("row-stable"));
});

test("dedicated selected same-name record retains exact null count and rank; source row order remains intact", () => {
  const draft=fixture();
  const before=prepareStudioIntervalMatrix(draft).raw;
  const out=projectProtectedIntervalToGallery(draft,origin,["row-stable-1"]);
  assert.deepEqual(out.spec.rows,[native.rows[1]]);
  assert.equal(out.provenance.rows[0].sourceRowId,"row-stable-1");
  assert.equal(prepareStudioIntervalMatrix(draft).raw,before);
  assert.throws(()=>projectProtectedIntervalToGallery(draft,origin,["stale"]),/来源行/);
  draft.spec.rows[1].hidden=true;
  assert.throws(()=>projectProtectedIntervalToGallery(draft,origin,["row-stable-1"]),/隐藏/);
});

test("invalid metadata, bad role mapping and signed zero cannot silently enter native interval output", () => {
  const draft=fixture();
  const invalid=structuredClone(draft);invalid.intervalTransfer!.columnIds.low=invalid.intervalTransfer!.columnIds.value;
  assert.throws(()=>projectProtectedIntervalToGallery(invalid,origin,["row-stable-0"]),/重复/);
  const z=structuredClone(draft);z.spec.rows[0].values[z.columnIds!.indexOf(z.intervalTransfer!.columnIds.value)]=-0;
  assert.throws(()=>projectProtectedIntervalToGallery(z,origin,["row-stable-0"]),/无损/);
  assert.throws(()=>projectProtectedIntervalToGallery({...draft,intervalTransfer:undefined},origin,["row-stable-0"]),/受保护/);
});
