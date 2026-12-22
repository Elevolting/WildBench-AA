import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeMatrixDraft, serializeMatrixDraft } from "../src/shared/matrix-document";
import { editableChartCopy, lineSnapshotTimes, timelineSnapshotTimes } from "../src/shared/charts/editable-chart-copy";
import { projectMatrixToGallery } from "../src/shared/charts/matrix-chart-projection";
import { normalizeColumn } from "../src/shared/matrix-scoring";
import { readChartSpec, type MetricChartSpec, type XYChartSpec } from "../src/shared/charts/chart-spec";

const identify = (kind: "row" | "column", index: number) => `${kind}-copy-${index}`;
function fixture(): MetricChartSpec {
  return {
    kind: "group", title: "同名条目", description: "合成", source: "公开样例", referenceUrl: "https://example.com/source",
    measures: [
      { label: "得分", role: "score", format: "number", better: "higher", reversed: false, scale: "linear" },
      { label: "耗时", role: "score", unit: "ms", format: "number", better: "lower", reversed: true, scale: "linear" },
    ],
    weights: [70, 30],
    rows: [
      { name: "同名", provider: "OpenAI", group: "OpenAI", values: [0, null] },
      { name: "隐藏项", provider: "OpenAI", group: "OpenAI", hidden: true, values: [92, 100] },
      { name: "同名", provider: "OpenAI", group: "OpenAI", values: [73, 120] },
    ],
    selection: [0, 1, 2],
  };
}

test("the visible order survives a matrix document roundtrip with independent same-name rows", () => {
  const input = fixture();
  const unmodified = JSON.stringify(input);
  const result = editableChartCopy(input, [2, 1, 0], identify);
  assert.deepEqual([result.selectionCount, result.excludedCount], [2, 1]);
  const actual = decodeMatrixDraft(serializeMatrixDraft(result.draft), () => {throw new Error("unexpected legacy document");});
  assert.deepEqual(actual.spec.rows.map(row => row.values), [[73, 120], [0, null]]);
  assert.deepEqual(actual.spec.rows.map(row => row.name), ["同名", "同名"]);
  assert.deepEqual(actual.rowIds, ["row-copy-2", "row-copy-0"]);
  assert.deepEqual(actual.columnIds, ["column-copy-0", "column-copy-1"]);
  assert.deepEqual(actual.spec.measures, input.measures);
  assert.deepEqual(actual.weights, [70, 30]);
  assert.equal(actual.spec.source, input.source);
  assert.equal(actual.spec.referenceUrl, input.referenceUrl);
  result.draft.spec.rows[0].values[0] = 55;
  assert.equal(JSON.stringify(input), unmodified);
});

test("incompatible specs, duplicate or invalid selections, empty rows and ambiguous IDs are rejected", () => {
  const input = fixture();
  assert.throws(() => editableChartCopy({ ...input, kind: "ternary" }, undefined, identify), /没有可直接复制/);
  assert.throws(() => editableChartCopy(input, [2, 2], identify), /行选择已失效/);
  assert.throws(() => editableChartCopy(input, [3], identify), /行选择已失效/);
  assert.throws(() => editableChartCopy(input, [1], identify), /没有可复制/);
  assert.throws(() => editableChartCopy(input, [0, 2], () => "same"), /独立的行列标识/);
});


test("radar and normalized-share copies use selected raw measurement values, not projected magnitudes", () => {
  const input = fixture();
  for (const kind of ["radar", "share"] as const) {
    const copy = editableChartCopy({ ...input, kind }, [2, 0], identify);
    assert.deepEqual(copy.sourceIndices, [2, 0]);
    assert.deepEqual(copy.draft.spec.rows.map(row => row.values), [[73, 120], [0, null]]);
    assert.deepEqual(copy.draft.spec.measures, input.measures);
  }
});

test("a radar copy preserves raw values and does not persist source graph semantics", () => {
  const input = fixture();
  const radar: MetricChartSpec = {
    ...input, kind: "radar",
    measures: [...input.measures,
      { ...input.measures[0], label: "全零" },
      { ...input.measures[0], label: "缺测对照" }],
    weights: undefined, selection: undefined,
    rows: [
      { name: "合成甲", provider: "合成", group: "合成", values: [80, 2, 0, null] },
      { name: "合成乙", provider: "合成", group: "合成", values: [60, 6, 0, 5] },
      { name: "合成丙", provider: "合成", group: "合成", values: [100, 10, 0, null] },
    ],
  };
  const result = editableChartCopy(radar, [0, 1], identify).draft;
  assert.equal(result.spec.kind, "matrix");
  assert.deepEqual(result.rowIds, ["row-copy-0", "row-copy-1"]);
  assert.deepEqual(result.spec.rows.map(row => row.values), [[80, 2, 0, null], [60, 6, 0, 5]]);
  assert.deepEqual(result.spec.measures, radar.measures);
  assert.equal(result.spec.source, radar.source);
  assert.equal(result.appearance.radarRows, undefined);
  const projected = (rows: typeof radar.rows) => {
    const columns = radar.measures.map((measure, index) => normalizeColumn(rows, index, measure.better));
    return rows.map((_, index) => columns.map(column => column[index] === null ? null : column[index]! * 100));
  };
  // Excluding a drawing series is not removing a source row from the reference set.
  assert.deepEqual(projected(radar.rows).slice(0, 2), [[50, 100, 100, null], [0, 50, 100, 100]]);
  assert.deepEqual(projected(result.spec.rows), [[100, 100, 100, null], [0, 0, 100, 100]]);
});

test("an explicit line snapshot preserves all series identities and only that instant's observations", () => {
  const at=Date.parse("2026-12-17T00:00:00.000Z"), before=at-1;
  const pair=(series: string, x: number, y: number) => ({name:"同名模型", provider:"合成",series,x,y});
  const line: XYChartSpec = {
    kind:"line",title:"合成时间轴",description:"作者原话",source:"合成时间来源",referenceUrl:"https://example.com/time-source",
    x:{label:"时刻",format:"date",scale:"linear",reversed:false,better:"higher"},
    y:{label:"时延",unit:"ms",format:"number",scale:"linear",reversed:false,better:"lower"},
    points:[pair("系列A",before,8),pair("系列B",at,9),pair("系列C",before,4),pair("系列A",at,0)],
  };
  const observed=JSON.stringify(line);
  assert.deepEqual(lineSnapshotTimes(line),[at,before]);
  assert.throws(() => editableChartCopy(line,undefined,identify),/时间快照/);
  const copy=editableChartCopy(line,undefined,identify,at).draft;
  assert.deepEqual(copy.spec.rows.map(row=>[row.name,row.group,row.values[0]]),[
    ["同名模型","系列A",0],["同名模型","系列B",9],["同名模型","系列C",null],
  ]);
  assert.deepEqual(copy.rowIds,["row-copy-0","row-copy-1","row-copy-2"]);
  assert.deepEqual(copy.spec.measures,[line.y]);
  assert.equal(copy.presentation?.showAverage,false);
  assert.equal(copy.presentation?.footerMode,"show");
  const roundtrip=decodeMatrixDraft(serializeMatrixDraft(copy),()=>{throw new Error("unexpected legacy document");});
  assert.equal(roundtrip.presentation?.showObservationMetadata,true);
  assert.equal(copy.spec.description,"作者原话\n原值快照（UTC）：2026-12-17T00:00:00.000Z");
  assert.equal(copy.spec.source,line.source);
  assert.equal(copy.spec.referenceUrl,line.referenceUrl);
  assert.deepEqual(editableChartCopy(line,[0,2],identify,before).draft.spec.rows.map(row=>row.values[0]),[8,4]);
  assert.equal(JSON.stringify(line),observed);
  assert.throws(() => editableChartCopy(line,undefined,identify,at+1),/实际记录/);
  assert.throws(() => editableChartCopy({ ...line, kind:"step", seriesRole:"metric" },undefined,identify,at),/实际记录/);
  assert.throws(() => editableChartCopy({ ...line, seriesRole:"metric" },undefined,identify,at),/实际记录/);
  assert.throws(() => editableChartCopy({ ...line,points:[...line.points,pair("系列A",at,1)] },undefined,identify,at),/不会自动合并/);
  assert.throws(() => editableChartCopy({ ...line,description:"保".repeat(380) },undefined,identify,at),/完整作者说明/);
});

test("relationship scatter copies exact distinct raw observations with independently mapped X and Y", () => {
  const point=(series:string,x:number,y:number)=>({name:"同名",provider:"合成厂",series,x,y});
  const raw = readChartSpec(JSON.stringify({
    kind:"scatter", title:"关系图",description:"作者原话",source:"合成出处",referenceUrl:"https://example.com/xy",
    x:{label:"测量",unit:"条",format:"number",scale:"linear",better:"higher",reversed:false},
    y:{label:"测量",unit:"秒",format:"number",scale:"linear",better:"lower",reversed:true},
    points:[point("甲",0,-2.125),point("甲",0,-2.125),point("乙",-3,7),point("乙",10,0)],
  }));
  assert.equal(raw.kind,"scatter");
  if (raw.kind !== "scatter") throw new Error("fixture");
  const copy=editableChartCopy(raw,undefined,identify);
  assert.deepEqual(copy.sourceIndices,[0,1,2,3]);
  assert.deepEqual(copy.draft.weights,[0,0]);
  assert.deepEqual(copy.draft.spec.rows.map(row=>[row.group,...row.values]),[["甲",0,-2.125],["甲",0,-2.125],["乙",-3,7],["乙",10,0]]);
  assert.equal(new Set(copy.draft.rowIds).size,4);
  assert.deepEqual(copy.draft.spec.rows.map(row=>row.sourceObservation),[1,2,3,4]);
  assert.deepEqual(decodeMatrixDraft(serializeMatrixDraft(copy.draft),()=>{throw new Error("unexpected legacy document");}).spec.rows.map(row=>row.sourceObservation),[1,2,3,4]);
  assert.deepEqual(copy.draft.spec.measures,[{...raw.x,label:"X · 测量"},{...raw.y,label:"Y · 测量"}]);
  assert.equal(copy.draft.spec.source,raw.source);
  assert.equal(copy.draft.spec.referenceUrl,raw.referenceUrl);
  assert.equal(copy.draft.spec.description,raw.description);
  assert.equal(copy.draft.presentation?.showObservationMetadata,true);
  assert.equal(copy.draft.presentation?.showAverage,false);
  const derivative=projectMatrixToGallery(copy.draft,{
    kind:"multiples", rows:copy.draft.rowIds ?? [], columns:copy.draft.columnIds ?? [],
  });
  assert.deepEqual(derivative.spec.rows.map(row=>[row.sourceObservation,row.group]),[[1,"甲"],[2,"甲"],[3,"乙"],[4,"乙"]]);
  const returned=editableChartCopy(derivative.spec,undefined,identify).draft;
  assert.deepEqual(returned.spec.rows,copy.draft.spec.rows);
  assert.equal(returned.presentation?.showObservationMetadata,true);
  const selected=editableChartCopy(raw,[2,0],identify);
  assert.deepEqual(selected.sourceIndices,[2,0]);
  assert.deepEqual(selected.draft.rowIds,[copy.draft.rowIds?.[2],copy.draft.rowIds?.[0]]);
  assert.throws(()=>editableChartCopy({...raw,kind:"linked"},undefined,identify),/坐标点关系/);
  assert.throws(()=>editableChartCopy({...raw,x:{...raw.x,format:"date"}},undefined,identify),/数值 X、Y/);
  assert.throws(()=>editableChartCopy({...raw,seriesRole:"metric"},undefined,identify),/数值 X、Y/);
  assert.throws(()=>editableChartCopy({...raw,points:[{...raw.points[0],samples:0}]},undefined,identify),/会丢失/);
  assert.throws(()=>editableChartCopy({...raw,points:Array.from({length:201},()=>raw.points[0])},undefined,identify),/超过 200/);
});

test("a styled gallery column copies raw names and values without transplanting its work-local display identity", () => {
  const src: MetricChartSpec = { ...fixture(), kind: "column", rows: fixture().rows.map((row, i) =>
    i === 2 ? { ...row, galleryRowId: "col-synthetic-id" } : row) };
  const before = JSON.stringify(src);
  const result = editableChartCopy(src, [2, 0], identify);
  assert.deepEqual(result.draft.rowIds, ["row-copy-2", "row-copy-0"]);
  const cold = decodeMatrixDraft(serializeMatrixDraft(result.draft), () => {throw new Error("not a legacy work");});
  assert.deepEqual(cold.spec.rows.map(row => [row.name, row.values, row.galleryRowId]),
    [["同名", [73, 120], undefined], ["同名", [0, null], undefined]]);
  assert.equal(cold.spec.source, src.source);
  assert.equal(JSON.stringify(src), before);
});

test("a raw step snapshot never invents carried observations or exposes a derived threshold history", () => {
  const t=Date.UTC(2026,11,17), prev=t-1;
  const point=(series:string,x:number,y:number)=>({name:"合成同名",provider:"合成",series,x,y});
  const step: XYChartSpec = {
    kind:"step", title:"合成阶梯",description:"原始说明",source:"合成出处",referenceUrl:"#",
    x:{label:"时间",format:"date",scale:"linear",reversed:false,better:"higher"},
    y:{label:"原时延",unit:"毫秒",format:"number",scale:"linear",reversed:false,better:"lower"},
    points:[point("仅早先",prev,7),point("已测零",t,0),point("同名另系列",t,8)],
  };
  const before=JSON.stringify(step);
  assert.deepEqual(timelineSnapshotTimes(step),[t,prev]);
  assert.deepEqual(editableChartCopy(step,undefined,identify,t).draft.spec.rows.map(row=>[row.group,row.values[0],row.sourceObservation]),[
    ["仅早先",null,undefined],["已测零",0,2],["同名另系列",8,3],
  ]);
  assert.equal(JSON.stringify(step),before);
  for (const derived of [{...step,seriesRole:"metric" as const},{...step,thresholdHistory:{observations:[],thresholds:[]}}]) {
    assert.equal(timelineSnapshotTimes(derived),undefined);
    assert.throws(()=>editableChartCopy(derived,undefined,identify),/门槛派生或指标阶梯/);
  }
  const sampled={...step,points:[{...step.points[0],samples:5},...step.points.slice(1)]};
  assert.equal(timelineSnapshotTimes(sampled),undefined);
  assert.throws(()=>editableChartCopy(sampled,undefined,identify),/样本数或观测顺序/);
  assert.throws(()=>editableChartCopy({...step,points:[...step.points,point("已测零",t,9)]},undefined,identify,t),/不会自动合并/);
});

test("a Pareto copy retains dominated, coincident, and zero raw measurements, not just the derived frontier", () => {
  const point=(series:string,x:number,y:number)=>({name:"同名合成",provider:"合成",series,x,y});
  const source: XYChartSpec = {
    kind:"frontier",title:"合成帕累托",description:"作者原文",source:"原出处",referenceUrl:"#",
    x:{label:"成本",unit:"USD/task",format:"number",scale:"linear",reversed:false,better:"lower"},
    y:{label:"测量",unit:"点",format:"number",scale:"linear",reversed:false,better:"higher"},
    points:[point("甲",0,10),point("乙",5,0),point("丙",0,10),point("丁",8,-2)],
  };
  const before=JSON.stringify(source);
  const {draft}=editableChartCopy(source,undefined,identify);
  assert.deepEqual(draft.weights,[0,0]);
  assert.deepEqual(draft.spec.rows.map(r=>[r.group,r.sourceObservation,...r.values]),
    [["甲",1,0,10],["乙",2,5,0],["丙",3,0,10],["丁",4,8,-2]]);
  assert.equal(new Set(draft.rowIds).size,4);
  assert.deepEqual(draft.spec.measures,[source.x,source.y]);
  assert.equal(draft.spec.source,source.source);
  assert.equal(draft.presentation?.showAverage,false);
  assert.equal(JSON.stringify(source),before);
  assert.throws(()=>editableChartCopy({...source,points:[{...source.points[0],order:1}]},undefined,identify),/样本数或观测顺序/);
});

test("box projection copies stored quantiles with exact whisker definitions and no automatic scoring", () => {
  const axis = {label:"原时延",unit:"毫秒",format:"number",better:"lower",reversed:false,scale:"linear"} as const;
  const box = readChartSpec(JSON.stringify({kind:"box",title:"箱线",description:"作者原文",source:"合成出处",referenceUrl:"#",measure:axis,
    whiskerPercentiles:[25,75],rows:[{name:"同名",provider:"合成",low:-3,q1:-3,median:0,q3:2,high:2},
      {name:"同名",provider:"合成",low:1,q1:1,median:4,q3:6,high:6}]}));
  assert.equal(box.kind,"box");
  if (box.kind!=="box") throw new Error("fixture");
  const before=JSON.stringify(box);
  const {draft}=editableChartCopy(box,undefined,identify);
  assert.deepEqual(draft.spec.measures.map(m=>[m.label,m.unit,m.better,m.role]),
    [["原时延 · 下须（P25）","毫秒","lower","uncertainty"],["原时延 · P25","毫秒","lower","uncertainty"],
     ["原时延 · P50","毫秒","lower",undefined],["原时延 · P75","毫秒","lower","uncertainty"],
     ["原时延 · 上须（P75）","毫秒","lower","uncertainty"]]);
  assert.deepEqual(draft.spec.rows.map(r=>[r.sourceObservation,r.values]),[[1,[-3,-3,0,2,2]],[2,[1,1,4,6,6]]]);
  assert.deepEqual(draft.weights,[0,0,0,0,0]);assert.equal(draft.presentation?.showAverage,false);
  assert.equal(draft.spec.description,"作者原文");
  assert.equal(JSON.stringify(box),before);
  const plain=editableChartCopy({...box,whiskerPercentiles:undefined},undefined,identify).draft;
  assert.equal(plain.spec.measures[0].label,"原时延 · 下须");
  assert.throws(()=>editableChartCopy({...box,measure:{...axis,componentOf:"不可丢定义"}},undefined,identify),/无损复制/);
});
