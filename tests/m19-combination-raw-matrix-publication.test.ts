import {test} from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {createHash} from "node:crypto";
import {MatrixPublicRoster,publicCompositionCaption} from "../src/app/builder/studio/matrix-public-combination-roster";
import {combinationPublicBody,combinationPublicationClient} from "../src/app/builder/studio/combination-publication-client";
import {bindLibrary} from "../src/app/builder/work-session-headers";
import type {WorkSummary} from "../src/shared/work-library";
import assert from "node:assert/strict";
import {readMatrixFile,serializeMatrixDraft,defaultMatrixAppearance,type MatrixDraft} from "../src/shared/matrix-document";
import {defaultMatrixPresentation} from "../src/shared/matrix-presentation";
import {withFigureFrame} from "../src/shared/figure-style";
import {framePresets,nativeMatrixFigureColumnKey} from "../src/shared/figure-frame";
import {publishMatrixDocument} from "../src/shared/matrix-publication-snapshot";
import {matrixPublication} from "../src/shared/matrix-scoring";
import {projectCombinationMatrix,recomputeCombinationMatrix,decodeCombinationMatrix,combinationMatrixBody,frozenCombinationMatrixMatchesSource} from "../src/shared/participant-matrix-publication";
import type {BenchmarkParticipant} from "../src/shared/benchmark-participant";
const p=(i:number):BenchmarkParticipant=>({schema:1,id:"private-entrant-"+i,displayName:"同名组合",mode:"sequence",
  members:[{kind:"harness",catalogId:"private-card-h",name:"合成工具",provider:"private-member",role:"调度",version:"2",endpoint:"private-endpoint-"+i,effort:null,serviceTier:null,configuration:"private-cfg"},
    {kind:"model",catalogId:"private-card-m",name:"合成模型",provider:"private-member",role:"生成",version:"3",endpoint:null,effort:"high",serviceTier:null,configuration:null}]});
const rowIds=["private-r-red","private-r-green","private-r-blue","private-r-gold"],columnIds=["private-quality","private-metric","private-cost"];
function draft():MatrixDraft{
  const m=(label:string,unit:string,better:"higher"|"lower")=>({label,unit,format:"number" as const,better,scale:"linear" as const,reversed:false});
  const measures=[m("质量分","分","higher"),m("私有指标","私用","higher"),{...m("每任务成本（USD）","USD/task","lower"),format:"usd" as const}];
  const keys=measures.map((m,i)=>nativeMatrixFigureColumnKey(columnIds[i],m)!);
  const view={...defaultMatrixPresentation("table"),figureStyle:withFigureFrame(undefined,{...framePresets[0].frame,rankColumns:[
    {key:keys[1],hidden:true},{key:keys[2],alias:"成本",showUnit:true}],rankOrder:[keys[2],keys[0],keys[1]]})};
  const values=[[111,901,34],[0,902,7.25],[null,903,9],[0,904,null]];
  return {rowIds,columnIds,presetId:"local",sortByWeighted:false,weights:[40,10,50],completeOnly:false,presentation:view,
    appearance:{...defaultMatrixAppearance,protagonistIndex:1,comparisonIndex:2,participation:{2:[0,1,3]},columnUnitLabels:{[columnIds[2]]:"私有作者注记"}},
    spec:{kind:"matrix",title:"合成公开原值",description:"private-description",source:"private-source",referenceUrl:"https://private.invalid/example",measures,
      rows:values.map((a,i)=>({name:i===0?"隐藏原名":"同名",provider:"合成",group:"private-group",values:a,...(i<3?{participant:p(i)}:{}),...(i===0?{hidden:true}:{})}))},
    publicMeasurements:[{rowId:rowIds[3],columnId:columnIds[0],dataset:"公开参照",datasetVersion:"1",sourceUrl:"https://bench.example.org/source",handEdited:true}]};
}
test("rank independently on entered raw values only; same names, hidden and reordered columns, true zero, missing and non-entry remain distinct",()=>{
  const d=draft(),src=serializeMatrixDraft(d),saved=readMatrixFile(src);
  const snap=projectCombinationMatrix(src),wire=combinationMatrixBody(snap);
  assert.deepEqual(decodeCombinationMatrix(wire),snap);assert.deepEqual(snap.rows.map(r=>r.id),["p2","p3","p4"]);
  assert.deepEqual(snap.columns.map(c=>[c.id,c.label,c.unit,c.displayUnit,c.better,c.weight,c.enteredCount,c.registeredCount]),
    [["c3","成本","USD/task","USD/task","lower",50,2,1],["c1","质量分","分",null,"higher",40,3,2]]);
  assert.deepEqual(snap.rows.map(r=>r.cells.map(c=>[c.state,c.value,c.rank])),[
    [["registered",7.25,1],["registered",0,1]],[["not-entered",null,null],["missing",null,null]],
    [["missing",null,null],["registered",0,1]]]);
  assert.deepEqual(snap.rows[0].composition?.members.map(x=>[x.kind,x.name,x.role,x.version,x.effort]),[["harness","合成工具","调度","2",null],["model","合成模型","生成","3","high"]]);
  assert.deepEqual(snap.pk,{left:"p2",right:"p3"});assert.equal(snap.sourcePolicy,"none");assert.deepEqual(snap.citations,[]);
  assert.equal(saved.spec.rows[2].values[2],9);assert.equal(serializeMatrixDraft(d),src);
  assert.doesNotMatch(wire,/private-|私有指标|私有作者注记|隐藏原名|bench\.example|weightedScore|gainOrigin|catalogId|endpoint|configuration/);
  assert.throws(()=>publishMatrixDocument(src));const cited=projectCombinationMatrix(src,true);
  assert.deepEqual(cited.citations,[{rowId:"p4",columnId:"c1",dataset:"公开参照",datasetVersion:"1",sourceUrl:"https://bench.example.org/source",handEdited:true}]);
  assert.equal(frozenCombinationMatrixMatchesSource(src,combinationMatrixBody(cited)),true);
  const projectedOrder=matrixPublication({...d,sortByWeighted:true},defaultMatrixPresentation("table"));
  const ordered=projectCombinationMatrix(serializeMatrixDraft({...d,sortByWeighted:true}));assert.equal(ordered.rowOrder,"frozen-display");
  assert.deepEqual(ordered.rows.map(r=>r.id),projectedOrder.weightedRows.map(r=>"p"+(projectedOrder.visibleIndices[r.originalIndex]+1)));
  assert.equal(ordered.rows.find(r=>r.id==="p3")?.cells[0].state,"not-entered");
});
test("only ordinary typed raw matrices; reject injected hidden/private/recalculation/roster/citation claims, never use source-free validation as historical proof",()=>{
  const base=draft(),src=serializeMatrixDraft(base),snapshot=projectCombinationMatrix(src);
  for(const change of [(s:typeof snapshot)=>{s.rows[1].cells[0].value=9;},(s:typeof snapshot)=>{s.rows[0].cells[1].rank=2;},
    (s:typeof snapshot)=>{s.columns[0].enteredCount=3;},(s:typeof snapshot)=>{s.rows[1].id=s.rows[0].id;},
    (s:typeof snapshot)=>{s.columns[1].displayUnit="s";},(s:typeof snapshot)=>{Object.assign(s.rows[0].composition!.members[0],{endpoint:"private-host"});},
    (s:typeof snapshot)=>{s.pk={left:"p1",right:"p2"};},(s:typeof snapshot)=>{s.citations=projectCombinationMatrix(src,true).citations;},
    (s:typeof snapshot)=>{s.sourcePolicy="eligible-public-citations";s.citations=[{...projectCombinationMatrix(src,true).citations[0],rowId:"p2"}];}]){
    const x=structuredClone(snapshot);change(x);assert.throws(()=>recomputeCombinationMatrix(x));
  }
  assert.throws(()=>decodeCombinationMatrix(combinationMatrixBody(snapshot)+"\n"));
  const description=structuredClone(snapshot);description.rows[0].composition!.members[0].role="复核";
  const alternate=combinationMatrixBody(description);assert.equal(decodeCombinationMatrix(alternate).rows[0].composition?.members[0].role,"复核");
  assert.equal(frozenCombinationMatrixMatchesSource(src,alternate),false);
  for(const v of [3,4,5,6])assert.throws(()=>projectCombinationMatrix(JSON.stringify({...JSON.parse(src),version:v})),/普通原值矩阵/);
  const pure={...base,spec:{...base.spec,rows:base.spec.rows.map(source=>{const row={...source};delete row.participant;return row;})}};assert.throws(()=>projectCombinationMatrix(serializeMatrixDraft(pure)),/普通原值矩阵/);
  const keys=base.spec.measures.map((m,i)=>nativeMatrixFigureColumnKey(columnIds[i],m)!);
  const allHidden={...base,presentation:{...defaultMatrixPresentation("table"),figureStyle:withFigureFrame(undefined,{...framePresets[0].frame,rankColumns:keys.map(key=>({key,hidden:true}))})}};
  assert.throws(()=>projectCombinationMatrix(serializeMatrixDraft(allHidden)),/普通原值矩阵/);
  const excluded={...base,spec:{...base.spec,selection:[1,3]}};const restricted=projectCombinationMatrix(serializeMatrixDraft(excluded));
  assert.deepEqual(restricted.rows.map(r=>r.id),["p2","p4"]);assert.equal(restricted.pk,null);
});
test("metadata and zero-weight raw metric remain separate; whole-roster aliases survive hiding and editing only a different cell",()=>{
  const initial=draft(),spec={...initial.spec,rows:initial.spec.rows.map(r=>({...r,name:"同名"}))};
  const d={...initial,spec},original=serializeMatrixDraft(d),v=projectCombinationMatrix(original);
  assert.deepEqual(v.rows.map(r=>r.variant),[2,3,null]);
  const next={...d,spec:{...spec,rows:spec.rows.map((r,i)=>i===1?{...r,values:[1.25,r.values[1],r.values[2]]}:r)}};
  const edited=projectCombinationMatrix(serializeMatrixDraft(next));
  assert.deepEqual(edited.rows[0].cells[1],{state:"registered",value:1.25,rank:1});assert.equal(edited.rows[2].cells[1].rank,2);
  assert.deepEqual(edited.rows.map(r=>[r.id,r.variant,r.composition]),v.rows.map(r=>[r.id,r.variant,r.composition]));
  const info={...d,spec:{...spec,measures:spec.measures.map((m,i)=>i===0?{...m,role:"sample-count" as const}:m)},weights:[40,10,0]};
  const k=projectCombinationMatrix(serializeMatrixDraft(info)),j=k.columns.findIndex(c=>c.id==="c1"),cost=k.columns.findIndex(c=>c.id==="c3");
  assert.equal(k.columns[j].role,"sample-count");assert.equal(k.columns[j].weight,0);
  for(const role of ["sample-count","uncertainty"] as const){const wrong=structuredClone(k);Object.assign(wrong.columns[j],{role,weight:40});assert.throws(()=>recomputeCombinationMatrix(wrong));}
  assert.equal(k.rows[0].cells[j].value,0);assert.equal(k.rows[0].cells[j].rank,null);
  assert.equal(k.columns[cost].weight,0);assert.deepEqual(k.rows[0].cells[cost],{state:"registered",value:7.25,rank:1});
  assert.equal(decodeCombinationMatrix(combinationMatrixBody(k)).columns[j].registeredCount,2);
});

test("ordinary public matrix preview shows three states, original column order and no derived weighted result",()=>{
  const snapshot=projectCombinationMatrix(serializeMatrixDraft(draft())),markup=renderToStaticMarkup(createElement(MatrixPublicRoster,{snapshot}));
  assert.match(markup,/成本 · c3/);assert.match(markup,/质量分 · c1/);assert.ok(markup.indexOf("成本 · c3")<markup.indexOf("质量分 · c1"));
  assert.match(markup,/登记单位：USD\/task/);assert.match(markup,/已参评 · 缺测/);assert.match(markup,/未参评/);assert.match(markup,/data-cell-state="registered"[^>]*>0/);
  assert.match(markup,/顺序协作/);assert.doesNotMatch(markup,/private-|>9<|901|902|903|904/);
  assert.match(markup,/\$7\.25/);
  const base=draft(),conflict={...base,spec:{...base.spec,measures:base.spec.measures.map((m,i)=>i===2?{...m,label:"每任务成本",unit:"EUR/task"}:i===0?{...m,label:"耗时",unit:"s",format:"percent" as const}:m)}};
  const mismatch=projectCombinationMatrix(serializeMatrixDraft(conflict)),before=combinationMatrixBody(mismatch),shown=renderToStaticMarkup(createElement(MatrixPublicRoster,{snapshot:mismatch}));
  assert.match(shown,/登记单位：EUR\/task/);assert.match(shown,/登记单位：s/);assert.match(shown,/显示原数/);assert.doesNotMatch(shown,/>\$7\.25(?:<|\s)|>0%(?:<|\s)/);assert.equal(combinationMatrixBody(mismatch),before);
  const parallel={...snapshot.rows[0].composition!,mode:"parallel" as const};assert.match(publicCompositionCaption(parallel,"同名"),/并行协作.* ＋ /);
});
test("shared publication client chooses the matrix route and validates a raw schema6 preview rather than interpreting it as ranking",async t=>{
  const library="synthetic-matrix-owner",id="synthetic-matrix-work",target:WorkSummary={id,version:3,title:"合成",kind:"matrix",updatedAt:"2026-01-01T00:00:00.000Z",count:3,trashed:false,lastOpened:null};
  const source=serializeMatrixDraft(draft()),snapshot=projectCombinationMatrix(source,false),wire=combinationMatrixBody(snapshot),digest=createHash("sha256").update(wire).digest("hex");
  const savedFetch=globalThis.fetch;bindLibrary(library);t.after(()=>{globalThis.fetch=savedFetch;bindLibrary();});
  let wrong=false;
  globalThis.fetch=async (input,init)=>{const url=new URL(String(input),"http://synthetic.local");assert.match(url.pathname,/combination-matrix-publications\/synthetic-matrix-work\/preview\/3$/);assert.equal(new Headers(init?.headers).get("X-WildBench-Library"),library);
    return new Response(JSON.stringify({library,id,schema:13,version:3,digest,includePublicSources:false,snapshot:wrong?{...snapshot,kind:"ranking"}:snapshot}),{status:200,headers:{"Content-Type":"application/json"}});};
  const client=combinationPublicationClient(library,target,()=>true),p=await client.preview(false);assert.equal(p.snapshot.kind,"matrix");assert.equal(combinationPublicBody(p.snapshot),wire);
  wrong=true;await assert.rejects(client.preview(false));
});
