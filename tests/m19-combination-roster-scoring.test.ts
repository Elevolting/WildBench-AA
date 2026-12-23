import { MatrixBenchmarkGroupedView } from "../src/app/builder/studio-matrix-extra-views";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useMatrixVisuals } from "../src/app/builder/studio/_matrix/studio-matrix-visuals";
import { MatrixTablePreview } from "../src/app/builder/studio/_matrix/studio-matrix-table-preview";
import { projectCombinationMatrix, combinationMatrixBody, frozenCombinationMatrixMatchesSource } from "../src/shared/participant-matrix-publication";
import { nativeMatrixFigureColumnKey, framePresets } from "../src/shared/figure-frame";
import { withFigureFrame } from "../src/shared/figure-style";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readBenchmarkParticipant } from "../src/shared/benchmark-participant";
import { matrixWeightTrial } from "../src/app/builder/studio/_matrix/matrix-weight-trial";
import { matrixPublication } from "../src/shared/matrix-scoring";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { publishedMatrixMarkdown } from "../src/app/builder/studio/_matrix/matrix-publication";
import { exportMatrixCsv } from "../src/app/builder/matrix-store";
import { importMatrix } from "../src/backend/matrix-import";
import { readMatrixImportResult } from "../src/shared/matrix-import";
const member=(name:string,kind:"harness"|"model")=>({kind,name,catalogId:name,provider:"合成",role:kind==="harness"?"运行":"作答",version:"v1",effort:null,endpoint:null,serviceTier:null,configuration:null});
function fixture(v:number,typed=true){
  const spec=readMatrixFile(JSON.stringify({kind:"matrix",title:"组合",description:"合成回归",source:"合成",referenceUrl:"#",measures:[{label:"质量",unit:"%",format:"number",better:"higher",scale:"linear",reversed:false},{label:"耗时",unit:"ms",format:"number",better:"lower",scale:"linear",reversed:false}],rows:[[999,999],[2.125,3],[0,0],[null,v]].map((values,i)=>({name:"同名",provider:"合成",group:"合成组",values,...(i===0?{hidden:true}:{}),...(typed?{participant:readBenchmarkParticipant({schema:1,id:"entrant-"+i,displayName:"同名",mode:"sequence",members:[member("H"+i,"harness"),member("A","model")]})}:{})}))}));
  return readMatrixFile(serializeMatrixFile({...spec,rowIds:["hidden","green","blue","gold"],columnIds:["quality","latency"],weights:[50,50],sortByWeighted:false,artwork:{logos:[],entries:[]},appearance:{...spec.appearance,participation:{0:[1,2,3],1:[1,2]}},presentation:defaultMatrixPresentation("table")}));
}
test("typed matrix masks explicitly excluded raw values before scoring, marks three states, retains original values in editable CSV",()=>{
 const d=fixture(9), changed=fixture(900), p=matrixPublication(d,d.presentation!), q=matrixPublication(changed,changed.presentation!);
 assert.deepEqual(p.weightedRows.map(r=>[r.row.values,r.weightedScore,r.measured]),[[[2.125,3],50,2],[[0,0],50,2],[[null,null],null,0]]);
 assert.deepEqual(q.weightedRows.map(r=>[r.row.values,r.weightedScore,r.measured]),p.weightedRows.map(r=>[r.row.values,r.weightedScore,r.measured]));
 const a=publishedMatrixMarkdown(d,d.presentation!), b=publishedMatrixMarkdown(changed,changed.presentation!);
 assert.equal(a,b);assert.match(a,/— \| 未参评/);assert.doesNotMatch(a,/900|999/);
 const csv=exportMatrixCsv(q.previewSpec,q.effectiveWeights,[...q.publishedRows].reverse(),{draft:changed,visibleIndices:q.visibleIndices});
 const imported=readMatrixImportResult(importMatrix({rawText:csv}));assert.deepEqual(imported.rows.map(r=>r.values),[[null,900],[0,0],[2.125,3]]);assert.deepEqual(imported.participantExchange?.rowIds,["gold","blue","green"]);assert.deepEqual(imported.participantExchange?.participation,{0:[0,1,2],1:[1,2]});
 assert.throws(()=>exportMatrixCsv(q.previewSpec,q.effectiveWeights,q.publishedRows,{draft:changed,visibleIndices:[0,2,3]}),/核对/);
 assert.deepEqual(changed.spec.rows[3].values,[null,900]);
 const trial=matrixWeightTrial({draft:changed,presentation:changed.presentation!,publication:q},0,75,[q.weightedRows[0]]);
 assert.ok(trial);assert.equal(trial.items[0].before.score,50);assert.equal(trial.items[0].after.score,60);
 const changedRoster={...changed,appearance:{...changed.appearance,participation:{0:[1,2,3],1:[1,2,3]}}};
 assert.equal(matrixWeightTrial({draft:changedRoster,presentation:changed.presentation!,publication:q},0,75,[q.weightedRows[0]]),null);
 const hiddenTyped={...changed,spec:{...changed.spec,rows:changed.spec.rows.map((r,i)=>{if(i===0)return r;const pure={...r};delete pure.participant;return pure;})}};
 const hiddenPub=matrixPublication(hiddenTyped,changed.presentation!);
 assert.throws(()=>exportMatrixCsv(hiddenPub.previewSpec,hiddenPub.effectiveWeights,hiddenPub.publishedRows,{draft:hiddenTyped,visibleIndices:hiddenPub.visibleIndices}),/没有组合项/);
});
test("legacy pure matrices preserve former chart-only roster and scoring",()=>{
 const d=fixture(9,false), q=matrixPublication(d,d.presentation!);assert.equal(q.weightedRows[2].row.values[1],9); assert.equal(q.weightedRows[2].notEntered,undefined);assert.equal(q.weightedRows[2].measured,1);
 assert.match(publishedMatrixMarkdown(d,d.presentation!),/\| 9 \|/);
});

test("new sorted raw snapshot follows the current roster, historic canonical order still rebinds to exact source and consent",()=>{
 const d=fixture(900), reordered={...d,sortByWeighted:true,rowIds:["hidden","blue","green","gold"],spec:{...d.spec,rows:[d.spec.rows[0],d.spec.rows[2],d.spec.rows[1],d.spec.rows[3]]}};
 const source=serializeMatrixFile(reordered),current=projectCombinationMatrix(source,false);
 assert.deepEqual(current.rows.map(r=>r.id),["p2","p3","p4"]);
 const old=combinationMatrixBody({...current,rows:[current.rows[1],current.rows[0],current.rows[2]]});
 assert.notEqual(old,combinationMatrixBody(current));assert.equal(frozenCombinationMatrixMatchesSource(source,old,false),true);
 assert.equal(frozenCombinationMatrixMatchesSource(source,old,true),false);
 assert.equal(frozenCombinationMatrixMatchesSource(source,combinationMatrixBody({...current,title:"错误标题"}),false),false);
});
test("typed copy Markdown honors hidden columns without exposing raw numbers or derived weighted score",()=>{
 const d=fixture(900), key=nativeMatrixFigureColumnKey(d.columnIds![1],d.spec.measures[1])!;
 const presentation={...d.presentation!,showAverage:true,figureStyle:withFigureFrame(undefined,{...framePresets[0].frame,rankColumns:[{key,hidden:true}]})};
 const md=publishedMatrixMarkdown(d,presentation);assert.doesNotMatch(md,/耗时|900|加权综合分/);assert.match(md,/质量/);assert.match(md,/仅复制可见原值列/);
 const allKeys=d.spec.measures.map((m,i)=>nativeMatrixFigureColumnKey(d.columnIds![i],m)!);
 const all={...presentation,figureStyle:withFigureFrame(undefined,{...framePresets[0].frame,rankColumns:allKeys.map(key=>({key,hidden:true}))})};
 assert.throws(()=>publishedMatrixMarkdown(d,all),/全部指标列已隐藏/);
});

test("typed Markdown retains registered quantity and does not decorate EUR or ms as dollars or percentages",()=>{
 const d=fixture(9), data={...d,spec:{...d.spec,measures:[{...d.spec.measures[0],label:"每任务费用",unit:"EUR/task",format:"usd" as const},{...d.spec.measures[1],label:"耗时",unit:"ms",format:"percent" as const}]}};
 const before=serializeMatrixFile(data),md=publishedMatrixMarkdown(data,data.presentation!);
 assert.match(md,/登记单位：EUR\/task/);assert.match(md,/登记单位：ms/);assert.doesNotMatch(md,/\$2\.125|3%/);assert.match(md,/2\.125/);assert.match(md,/3/);assert.equal(serializeMatrixFile(data),before);
});

test("typed paper labels registered units and raw aggregate without a false dollar or percent decoration",()=>{
 const original=fixture(9);
 const data={...original,weights:[100,0],spec:{...original.spec,measures:[{...original.spec.measures[0],label:"每任务费用",unit:"EUR/task",format:"usd" as const},{...original.spec.measures[1],label:"耗时",unit:"ms",format:"percent" as const}]}};
 const before=serializeMatrixFile(data);
 function Paper(){return createElement(MatrixTablePreview,{visuals:useMatrixVisuals(data,{...data.presentation!,showAverage:true},{}),sample:true});}
 const html=renderToStaticMarkup(createElement(Paper));
 assert.match(html,/登记单位：EUR\/task/);assert.match(html,/登记单位：ms/);assert.doesNotMatch(html,/\$2\.125|\$0|3%/);assert.match(html,/覆盖 1\/1/);assert.match(html,/未参评/);assert.equal(serializeMatrixFile(data),before);
});

test("typed grouped raw chart uses registered quantities in visible bar marks and hover titles, with raw zero and no hidden retained values",()=>{
 const d=fixture(900),data={...d,spec:{...d.spec,measures:[{...d.spec.measures[0],label:"费用（USD）",unit:"EUR/task",format:"usd" as const},{...d.spec.measures[1],label:"耗时（ms）",unit:"ms",format:"percent" as const}]}};
 const before=serializeMatrixFile(data);const presentation={...defaultMatrixPresentation("bench-group"),benchmarkScale:"raw" as const};
 function Plot(){const v=useMatrixVisuals(data,presentation,{});return createElement(MatrixBenchmarkGroupedView,{...v.comparisonProps,options:presentation,rowLabels:v.previewLabels,participation:v.visibleParticipation,combinationRoster:v.publication.combinationRoster,onOptionsChange:()=>{}});}
 const html=renderToStaticMarkup(createElement(Plot));assert.match(html,/2\.125 EUR\/task/);assert.match(html,/3 ms/);assert.match(html,/0 EUR\/task/);assert.match(html,/0 ms/);assert.match(html,/费用（USD） · 登记单位：EUR\/task/);assert.doesNotMatch(html,/耗时（ms）（ms）/);assert.doesNotMatch(html,/\$2\.125|3%|900 ms/);assert.equal(serializeMatrixFile(data),before);
 const unknown={...data,spec:{...data.spec,measures:[{...data.spec.measures[0],unit:undefined},data.spec.measures[1]],rows:data.spec.rows.map((r,i)=>i===1?{...r,values:[1.234567,3]}:r)}};
 function Unknown(){const v=useMatrixVisuals(unknown,presentation,{});return createElement(MatrixBenchmarkGroupedView,{...v.comparisonProps,options:presentation,rowLabels:v.previewLabels,participation:v.visibleParticipation,combinationRoster:v.publication.combinationRoster,onOptionsChange:()=>{}});}
 const precise=renderToStaticMarkup(createElement(Unknown));assert.match(precise,/1\.234567/);assert.match(precise,/未登记单位/);assert.doesNotMatch(precise,/\$1\.234567/);
});
