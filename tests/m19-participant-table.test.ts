import assert from "node:assert/strict";
import { test } from "node:test";
import { readBenchmarkParticipant, benchmarkParticipantKey } from "../src/shared/benchmark-participant";
import { entryHeader, entryModelHeader } from "../src/shared/participant-table";
import { csvCell, parseRowsWithLocation } from "../src/shared/delimited-table";
import { readDataset, type RankedModel } from "../src/shared/ranking";
import { readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { matrixPublication } from "../src/shared/matrix-scoring";
import { importMatrix } from "../src/backend/matrix-import";
import { importRanking } from "../src/backend/ranking/import";
import { readMatrixImportResult } from "../src/shared/matrix-import";
import { exportMatrixCsv } from "../src/app/builder/matrix-store";
import { rankingCsv } from "../src/app/builder/_leaderboards/ranking-table-export";
const model={kind:"model",catalogId:"catalog:A",name:'A, "主"',provider:"合成",role:"审,核",version:"v1",endpoint:null,effort:"max",serviceTier:null,configuration:'"预算",2'};
const harness={...model,kind:"harness",catalogId:"catalog:H",role:"运行"};
const pa=readBenchmarkParticipant({schema:1,id:"ha-max",displayName:"同名",mode:"router",members:[harness,model]});
const pb=readBenchmarkParticipant({...pa,id:"ha-low",members:[harness,{...model,effort:"low"}]});
const name='同名，"A,B"';
const row:RankedModel={name,provider:'供应, "甲"',score:0,cost:null,publicApi:null};
const board=readDataset(JSON.stringify({title:"数据",source:"原单项",sourceUrl:"#",metric:"耗时",sortDirection:"asc",
  models:[{...row,rowId:"stable-0",participant:pa},{...row,rowId:"stable-1",score:2,cost:0,participant:pb},{...row,rowId:"plain",cost:3}]}));
const rank=(text:string,mode:"replace"|"append"="replace")=>importRanking({rawText:text,mode,dataset:board,format:"decimal-point",direction:"asc",draftCount:board.models.length});
function encode(rows:string[][],sep:string) {return rows.map(c=>c.map(csvCell).join(sep)).join("\r\n");}
const parse=(s:string)=>parseRowsWithLocation(s).map(r=>r.cells);
test("ranked CSV/TSV: exact chosen entrant and row IDs survive quote/comma, edit controls never borrow a single-row source",()=>{
  const csv=rankingCsv(board,board.models), rows=parse(csv);
  assert.equal(rows[0][0],entryModelHeader("ranking"));assert.equal(rows[0].at(-1),entryHeader);
  for(const sep of [",","\t"]) {
    const result=rank(encode(rows,sep));assert.equal(result.kind,"ready");if(result.kind!=="ready") throw new Error("not ready");
    assert.deepEqual(result.dataset.models.map(r=>[r.rowId,r.name,r.score,r.cost,r.participant&&benchmarkParticipantKey(r.participant)]),
      board.models.map(r=>[r.rowId,r.name,r.score,r.cost,r.participant&&benchmarkParticipantKey(r.participant)]));
    assert.equal(result.dataset.sortDirection,"asc");assert.equal(result.dataset.source,"用户导入数据");
    assert.equal(result.dataset.sourceUrl,"#");assert.ok(result.dataset.models.every(r=>!r.originalMeasurement));
    assert.throws(()=>rank(encode(rows,sep),"append"),/重复/);
    const lost=structuredClone(rows);lost[2][2]="";lost[2][lost[0].length-1]="broken";
    assert.throws(()=>rank(encode(lost,sep)),/第 3 行.*JSON/);
    const spoof=structuredClone(rows),env=JSON.parse(spoof[2].at(-1)!);env.participant.id=pa.id;
    spoof[2][spoof[0].length-1]=JSON.stringify(env);assert.throws(()=>rank(encode(spoof,sep)),/两套/);
  }
  assert.throws(()=>rankingCsv(board,[{...row,originalMeasurement:{score:0,cost:null,source:"旧",sourceUrl:"#",participant:pa}}]),/完整可编辑 JSON/);
  assert.throws(()=>rankingCsv(board,[{...board.models[0],ci:0}]),/完整可编辑 JSON/);
  const ordinary=rankingCsv(board,[row]);assert.doesNotMatch(ordinary,/WildBench 参评|参评项〔/);
});
function matrix():MatrixDraft {
  const spec={kind:"matrix",title:"同名指标",description:"合成",source:"合成",referenceUrl:"#",measures:[
    {label:"得分",format:"number",better:"higher",scale:"linear",reversed:false},
    {label:"费用",unit:"EUR/task",comparisonGroup:"同一基准",format:"number",better:"lower",scale:"linear",reversed:true}],
    rows:[{name,provider:"甲",group:"隐藏",hidden:true,values:[99,8]},{name,provider:"甲",group:"甲组",values:[0,null],participant:pa},
      {name,provider:"乙",group:"乙组",publicApi:false,values:[2,0],participant:pb}]};
  const d=readMatrixFile(JSON.stringify(spec));return {...d,appearance:{...d.appearance,participation:{0:[0,2],1:[1,2]}},
    weights:[60,40],rowIds:["hidden","rzero","rtwo"],columnIds:["quality","eurtask"],presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]}};
}
test("matrix: hidden/reordered same-name rows map raw zero, missing and not enrolled by source index; preserve units, weights and original IDs",()=>{
  const d=matrix();const pub=matrixPublication(d,d.presentation!);
  const reversed=[...pub.publishedRows].reverse();
  const csv=exportMatrixCsv(pub.previewSpec,pub.effectiveWeights,reversed,{draft:d,visibleIndices:pub.visibleIndices});
  assert.doesNotMatch(csv,/隐藏|hidden/);const rows=parse(csv);
  assert.equal(rows[0][0],entryModelHeader("matrix"));assert.equal(rows[0].at(-1),entryHeader);
  for(const sep of [",","\t"]) {
    const m=readMatrixImportResult(importMatrix({rawText:encode(rows,sep)}));
    assert.deepEqual(m.rows.map(r=>[r.participant?.id,r.group,r.publicApi,r.values]),[["ha-low","乙组",false,[2,0]],["ha-max","甲组",undefined,[0,null]]]);
    assert.deepEqual(m.participantExchange,{schema:1,rowIds:["rtwo","rzero"],columnIds:["quality","eurtask"],participation:{0:[0],1:[0,1]}});
    assert.deepEqual(m.measures,d.spec.measures);assert.deepEqual(m.weights,[60,40]);assert.equal(m.reviewColumns,undefined);
    const cold=readMatrixFile(serializeMatrixFile({...d,rowIds:m.participantExchange!.rowIds,
      columnIds:m.participantExchange!.columnIds,spec:{...d.spec,rows:m.rows,measures:m.measures},weights:m.weights,
      appearance:{...d.appearance,participation:m.participantExchange!.participation}}));
    assert.deepEqual(cold.spec.rows.map(r=>r.participant?.id),["ha-low","ha-max"]);assert.deepEqual(cold.rowIds,["rtwo","rzero"]);
    for(const corrupt of ["not-json",JSON.stringify({...JSON.parse(rows[2].at(-1)!),rowId:"rtwo"}),
      JSON.stringify({...JSON.parse(rows[2].at(-1)!),roster:[true]})]) {
      const bad=structuredClone(rows);bad[2][bad[0].length-1]=corrupt;assert.throws(()=>importMatrix({rawText:encode(bad,sep)}));
    }
    const mismatch=structuredClone(rows), meta=JSON.parse(mismatch[1].at(-1)!);meta.columns[0].measure.better="lower";
    mismatch[1][mismatch[0].length-1]=JSON.stringify(meta);assert.throws(()=>importMatrix({rawText:encode(mismatch,sep)}),/表头不符/);
  }
  assert.throws(()=>exportMatrixCsv(pub.previewSpec,pub.effectiveWeights,reversed,{draft:d,visibleIndices:[0,1]}),/核对/);
  assert.throws(()=>importMatrix({rawText:csv.replace(entryModelHeader("matrix"),"模型")}),/缺少声明版本/);
  assert.deepEqual(importMatrix({rawText:"模型\t厂商\t组合配置JSON\t"+entryHeader+"\nA\t合成\t2\t3"}).rows[0].values,[2,3]);
});

test("versioned matrix: visible registered units match even with commas/quotes/brackets; raw cells and a single row-independent declaration",()=>{
  const draft=matrix();
  const source=(label:string,unit:string,format:"number"|"usd"|"date"="number")=>{
    const d={...draft,spec:{...draft.spec,measures:[draft.spec.measures[0],{...draft.spec.measures[1],label,format,unit}]}};
    const pub=matrixPublication(d,d.presentation!);
    return parse(exportMatrixCsv(pub.previewSpec,pub.effectiveWeights,[...pub.publishedRows].reverse(),{draft:d,visibleIndices:pub.visibleIndices}));
  };
  const expense=source("费用","EUR/task"),elapsed=source("耗时（ms）","ms"),dollars=source("费用(USD/task)","USD/task","usd");
  const weird='单位，带",括号〔〕';
  const special=source('指标〔登记单位 "自定义"〕',weird);
  for(const sep of [",","\t"]) {
    const read=(rows:string[][])=>importMatrix({rawText:encode(rows,sep)});
    assert.ok(expense[0][3].endsWith('〔登记单位 "EUR/task"〕'));assert.ok(expense[0][2].endsWith("〔单位未登记〕"));
    assert.equal(read(special).measures[1].unit,weird);assert.equal(read(special).measures[1].label,'指标〔登记单位 "自定义"〕');
    for(const input of [expense,elapsed,dollars]) for(const decorated of ["2%","$2","€2","USD 2","**2**","1,234","1e-400","1.01e15"]) {
      const bad=structuredClone(input);bad[1][3]=decorated;assert.throws(()=>read(bad),/原始数值/);
    }
    const numbers=structuredClone(expense);numbers[1][3]="-2.5e-2";numbers[2][3]="0";assert.deepEqual(read(numbers).rows.map(r=>r.values[1]),[-0.025,0]);
    for(const [value,ok] of [["2024-02-29",true],["2023-02-29",false],["02/03/2024",false]] as const) {
      const dates=source("日期","ms","date");dates[1][3]=value;
      if(ok)assert.equal(read(dates).rows[0].values[1],Date.UTC(2024,1,29));else assert.throws(()=>read(dates),/原始数值/);
    }
    const out=read([expense[0],expense[2],expense[1]]);
    assert.deepEqual(out.participantExchange?.rowIds,["rzero","rtwo"]);assert.deepEqual(out.participantExchange?.participation,{0:[1],1:[0,1]});
    assert.deepEqual(out.rows.map(r=>r.values),[[0,null],[2,0]]);
    const changeEnv=(data:string[][],i:number,change:(e:{columns?:{measure:{unit?:string}}[]})=>void)=>{const value=JSON.parse(data[i].at(-1)!);change(value);data[i][data[i].length-1]=JSON.stringify(value);};
    for(const kind of ["removed","duplicated"]) {
      const rows=structuredClone(expense),columns=JSON.parse(rows[1].at(-1)!).columns;
      if(kind==="removed")changeEnv(rows,1,e=>delete e.columns);else changeEnv(rows,2,e=>{e.columns=columns;});
      assert.throws(()=>read(rows),/指标声明/);
    }
    const labelChange=structuredClone(expense);labelChange[0][3]=labelChange[0][3].replace("EUR/task","EUR/token");
    assert.throws(()=>read(labelChange),/表头不符/);
    const dataChange=structuredClone(expense);changeEnv(dataChange,1,e=>{e.columns![1].measure.unit="USD/task";});
    assert.throws(()=>read(dataChange),/表头不符/);
    const inconsistent=structuredClone(dollars);inconsistent[0][3]=inconsistent[0][3].replace('"USD/task"','"EUR/task"');
    changeEnv(inconsistent,1,e=>{e.columns![1].measure.unit="EUR/task";});
    assert.throws(()=>read(inconsistent),/明确单位与登记单位/);
    const perTask=source("每任务成本（USD）","USD/task","usd");
    assert.equal(read(perTask).measures[1].unit,"USD/task");
    perTask[0][3]=perTask[0][3].replace('"USD/task"','"USD/1M tokens"');
    changeEnv(perTask,1,e=>{e.columns![1].measure.unit="USD/1M tokens";});
    assert.throws(()=>read(perTask),/明确单位与登记单位/);
    // Header and registration can still contradict a per-task caption even when both were edited together.
    for(const [legit,misleading,unit] of [
      ["成本（USD/1M tokens）","每任务成本（USD/1M tokens）","USD/1M tokens"],
      ["耗时（ms）","每任务耗时（ms）","ms/1M tokens"],
      ["Unit cost (USD/1M tokens)","Cost per task (USD/1M tokens)","USD/1M tokens"],
    ] as const) {
      const data=source(legit,unit);data[0][3]=data[0][3].replace(legit,misleading);
      changeEnv(data,1,e=>{Object.assign(e.columns![1].measure,{label:misleading});});
      assert.throws(()=>read(data),/明确单位与登记单位/);
      assert.throws(()=>source(misleading,unit),/明确单位与登记单位/);
    }
    for(const [caption,unit] of [["每百万token成本（USD）","USD/1M tokens"],["每百万词元费用（USD）","USD/1M tokens"],
      ["Cost per 1M tokens (USD)","USD/百万tokens"],["每任务耗时（ms）","ms/task"],["指标（试验乙）","EUR/task"]]) {
      const result=read(source(caption,unit));assert.equal(result.measures[1].label,caption);assert.equal(result.measures[1].unit,unit);
    }

  }
  assert.throws(()=>source("每任务成本（USD）","USD/1M tokens","usd"),/明确单位与登记单位/);
  assert.throws(()=>source("费用(USD/task)","USD/1M tokens"),/明确单位与登记单位/);
  const old=importMatrix({rawText:"模型,厂商,指标\n甲,合成,2%"});assert.equal(old.rows[0].values[0],2);
});
