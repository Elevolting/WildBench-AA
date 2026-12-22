import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixDraft } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { planMatrixRangeTimeConversion, wholeMatrixRangeUnitColumns } from "../src/shared/matrix-range-unit";

function fixture() {
  return readMatrixFile(JSON.stringify({
    type: "wildbench-matrix", version: 1, presetId: "synthetic",
    rowIds: ["first", "same-name", "hidden"], columnIds: ["ms-axis", "min-axis", "currency"],
    spec: {
      kind: "matrix", title: "单位合成样例", description: "作者原话", source: "合成来源", referenceUrl: "#",
      measures: [["延时", "ms"], ["原耗时", "min"], ["成本", "USD/task"]].map(([label,unit]) =>
        ({label, unit, format:"number", scale:"linear", better:"lower", reversed:true})),
      rows: [
        {name:"同名",provider:"合成",group:"甲",sourceObservation:11,values:[0,2,9]},
        {name:"同名",provider:"合成",group:"乙",sourceObservation:17,values:[null,0,null]},
        {name:"隐藏",provider:"合成",group:"丙",sourceObservation:38,hidden:true,values:[2500,null,0]},
      ],
    }, weights:[0,0,0], sortByWeighted:false, appearance:defaultMatrixAppearance, completeOnly:false, presentation:defaultMatrixPresentation("table"), artwork:{logos:[],entries:[]},
  }));
}
const pick=(rows:string[], cols:string[])=>rows.flatMap(row=>cols.map(column=>({row, column})));

test("whole two-column range converts explicit time to one unit without discarding ordered IDs, author, zero or missing", () => {
  const draft=fixture(), before=serializeMatrixDraft(draft);
  const cells=pick(["hidden","same-name","first"],["min-axis","ms-axis"]);
  assert.deepEqual(wholeMatrixRangeUnitColumns(draft,cells),["ms-axis","min-axis"]);
  const {next,plans}=planMatrixRangeTimeConversion(draft,cells,"s");
  assert.deepEqual(plans.map(x=>[x.label,x.from,x.to]),[["延时","ms","s"],["原耗时","min","s"]]);
  const saved=readMatrixFile(serializeMatrixDraft(next));
  assert.deepEqual(saved.spec.rows.map(row=>row.values),[[0,120,9],[null,0,null],[2.5,null,0]]);
  assert.deepEqual(saved.spec.measures.map(x=>x.unit),["s","s","USD/task"]);
  assert.deepEqual(saved.rowIds,draft.rowIds);assert.deepEqual(saved.columnIds,draft.columnIds);
  assert.deepEqual(saved.spec.rows.map(({values,...row})=>{void values;return row;}),draft.spec.rows.map(({values,...row})=>{void values;return row;}));
  assert.equal(saved.spec.description,"作者原话");
  assert.equal(serializeMatrixDraft(draft),before);
});

test("partial and protected scopes, mixed dimensions, ambiguous labels and missing units cannot prepare any range write", () => {
  const draft=fixture(), rows=draft.rowIds!, cols=draft.columnIds!;
  const full=pick(rows,cols.slice(0,2)), before=serializeMatrixDraft(draft);
  assert.throws(()=>planMatrixRangeTimeConversion(draft,pick(rows.slice(0,2),cols.slice(0,2)),"s"),/含隐藏行/);
  assert.throws(()=>planMatrixRangeTimeConversion(draft,pick(rows,cols),"s"),/第 3 列.*不同分母/);
  assert.throws(()=>planMatrixRangeTimeConversion({...draft,boxTransfer:{} as NonNullable<typeof draft.boxTransfer>},full,"s"),/专用作品/);
  assert.throws(()=>planMatrixRangeTimeConversion({...draft,appearance:{...draft.appearance,columnUnitLabels:{"min-axis":"作者注明 min"}}},full,"s"),/作者原话/);
  assert.throws(()=>planMatrixRangeTimeConversion({...draft,spec:{...draft.spec,measures:draft.spec.measures.map(m=>({...m,unit:undefined}))}},full,"s"),/未识别单位/);
  assert.equal(serializeMatrixDraft(draft),before);
});
