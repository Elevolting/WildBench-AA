import assert from "node:assert/strict";
import { test } from "node:test";
import { compositionAuthoringIssue, gainIssue, rawStackIssue } from "../src/shared/charts/matrix-chart-compatibility";
import { projectMatrixToGallery } from "../src/shared/charts/matrix-chart-projection";
import { editableChartCopy } from "../src/shared/charts/editable-chart-copy";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { defaultMatrixAppearance, type MatrixDraft } from "../src/shared/matrix-document";
const matrix: MatrixDraft={presetId:"custom-saved",rowIds:["a","b","c"],columnIds:["latency","quality"],weights:[1,1],sortByWeighted:true,
  appearance:defaultMatrixAppearance,spec:{kind:"matrix",title:"纯合成",description:"作者样本",source:"作者",referenceUrl:"#",
    rows:[
      {name:"同名",provider:"甲",group:"合成",values:[0,null]},
      {name:"同名",provider:"乙",group:"合成",values:[15,84]},
      {name:"隐藏项",provider:"乙",group:"合成",values:[5,81],hidden:true},
    ],
    measures:[{label:"耗时",unit:"ms",role:"score",format:"number",better:"lower",scale:"linear",reversed:false},
      {label:"质量",unit:"分",role:"score",format:"number",better:"higher",scale:"linear",reversed:false}],
  }};
test("reverse projection retains rows in original order, selected column order, raw zero, missing, and source",()=>{
  const before=JSON.stringify(matrix);
  const result=projectMatrixToGallery(matrix,{kind:"multiples",rows:["b","a"],columns:["quality","latency"]});
  assert.deepEqual(result.spec.rows.map(row=>row.values),[[null,0],[84,15]]);
  assert.deepEqual(result.spec.measures.map(m=>[m.unit,m.better]),[["分","higher"],["ms","lower"]]);
  assert.deepEqual(result.spec.rows.map(row=>row.provider),["甲","乙"]);
  assert.equal(result.spec.source,"作者");
  result.spec.rows[0].values[0]=1;
  assert.equal(JSON.stringify(matrix),before);
});
test("reverse projection rejects hidden rows and misaligned grouped units rather than inventing a projection",()=>{
  assert.throws(()=>projectMatrixToGallery(matrix,{kind:"group",rows:["a"],columns:["quality","latency"]}),/相同单位/);
  assert.throws(()=>projectMatrixToGallery(matrix,{kind:"column",rows:["c"],columns:["quality"]}),/隐藏/);
  assert.throws(()=>projectMatrixToGallery(matrix,{kind:"column",rows:["a"],columns:["unknown"]}),/所选行列已经变化/);
});

test("stack copy needs explicit shared components and compatible actual units, retains zero and missing",()=>{
  const rows=["b","a"], columns=["latency","quality"];
  const m=structuredClone(matrix);
  for (const x of m.spec.measures) {x.componentOf="合成总量";}
  assert.throws(()=>projectMatrixToGallery(m,{kind:"stack",rows,columns}),/同单位/);
  m.spec.measures[1].unit="毫秒";
  const projection=projectMatrixToGallery(m,{kind:"stack",rows,columns});
  assert.deepEqual(projection.spec.rows.map(x=>x.values),[[0,null],[15,84]]);
  assert.deepEqual(projection.spec.measures.map(x=>x.unit),["ms","毫秒"]);
  assert.equal(gainIssue(m.spec.measures,{base:0,enhanced:1})?.includes("越高越好"),true);
  for (const x of m.spec.measures) {x.comparisonGroup="同一指标"; x.better="higher";}
  assert.equal(gainIssue(m.spec.measures,{base:0,enhanced:1}),null);
  m.spec.measures[1].unit="s";
  assert.match(gainIssue(m.spec.measures,{base:0,enhanced:1})??"",/同一单位/);
  m.spec.measures[1].unit="ms";
  delete m.spec.measures[1].componentOf;
  assert.match(rawStackIssue(m.spec,undefined)??"",/总量/);
  assert.throws(()=>projectMatrixToGallery(m,{kind:"stack",rows,columns}),/总量/);
});

test("gallery stack copy points to an available option while other callers keep their existing message", () => {
  const old = "区间上下界、样本量不能计入总分。请切换到区间图查看原始测量。";
  for (const role of ["uncertainty", "sample-count"] as const) {
    const source = structuredClone(matrix);
    source.spec.measures[1].role = role;
    const before = JSON.stringify(source);
    assert.throws(() => projectMatrixToGallery(source, {
      kind: "stack", rows: ["a", "b"], columns: ["latency", "quality"],
    }), { message: "区间上下界、样本量不能作为原始堆叠的组成项。可改选「基准小多图」复制原值列；不还原区间图或箱线图。" });
    assert.equal(rawStackIssue(source.spec, undefined), old);
    for (const kind of ["stack", "share"] as const) {
      assert.equal(compositionAuthoringIssue(undefined, { ...source.spec, kind }), old);
    }
    assert.equal(JSON.stringify(source), before);
  }
});

test("new or redefined compositions require one explicit quantity and unit without rewriting legacy charts", () => {
  const measure={label:"第一组成",unit:"毫秒",componentOf:"总耗时",format:"number" as const,better:"lower" as const,scale:"linear" as const,reversed:false};
  const table={kind:"stack" as const,title:"合成",description:"作者说明",source:"合成出处",referenceUrl:"#",
    measures:[measure,{...measure,label:"第二组成",unit:"ms"}],
    rows:[{name:"同名",provider:"合成厂",group:"合成",values:[0,5]},{name:"同名",provider:"合成厂",group:"合成",values:[null,1]}]};
  const denominators={...table,measures:[measure,{...table.measures[1],unit:"秒"}]};
  const missing={...table,measures:table.measures.map(m=>({...m,unit:undefined,componentOf:undefined}))};
  for (const kind of ["stack","share"] as const) {
    assert.equal(compositionAuthoringIssue(undefined,{...table,kind}),null);
    assert.match(compositionAuthoringIssue(undefined,{...denominators,kind})??"",/同单位/);
    assert.match(compositionAuthoringIssue(undefined,{...missing,kind})??"",/明确的单位/);
    assert.match(compositionAuthoringIssue({...missing,kind,rows:[]},{...missing,kind})??"",/明确的单位/);
    assert.equal(compositionAuthoringIssue({...missing,kind},{...missing,kind,title:"改标题"}),null);
    assert.match(compositionAuthoringIssue({...table,kind},{...denominators,kind})??"",/同单位/);
    assert.match(compositionAuthoringIssue(undefined,{...table,kind,measures:[measure,{...measure,componentOf:"另一总量"}]})??"",/总量/);
  }
});

test("protected long-label box does not enter a lossy generic Gallery projection", () => {
  const source = readChartSpec(JSON.stringify({
    kind: "box", title: "合成", description: "作者原文", source: "合成出处", referenceUrl: "#",
    measure: { label: "时".repeat(50), unit: "ms", format: "number", better: "lower", scale: "linear", reversed: false },
    whiskerPercentiles: [12.5, 85],
    rows: [{ name: "同名", provider: "甲", low: -3, q1: -2, median: 0, q3: 2, high: 6 }],
  }));
  const { draft } = editableChartCopy(source, [0], (kind, i) => kind + "-" + i);
  assert.ok(draft.boxTransfer);
  const original = JSON.stringify(draft);
  for (const kind of ["column", "group", "multiples", "stack"] as const) {
    assert.throws(() => projectMatrixToGallery(draft, {
      kind, rows: draft.rowIds!, columns: kind === "column" ? [draft.columnIds![2]] : draft.columnIds!,
    }), /不能无损保留此箱线来源定义.*可编辑矩阵 JSON/);
  }
  assert.equal(JSON.stringify(draft), original);
});
