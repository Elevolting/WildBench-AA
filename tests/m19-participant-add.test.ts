import assert from "node:assert/strict";
import { test } from "node:test";
import { readDataset } from "../src/shared/ranking";
import { manualSource } from "../src/shared/score-measurement";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../src/shared/matrix-document";
import { readBenchmarkParticipant, benchmarkParticipantKey } from "../src/shared/benchmark-participant";
import { appendRankingParticipant, appendMatrixParticipant, confirmsRankingParticipant, type ParticipantAdd } from "../src/shared/participant-add";
import { selectedParticipantMember } from "../src/app/builder/_catalog/participant-member";
import { rankingParticipantTarget, matrixParticipantTarget, ParticipantReceiptUnclear } from "../src/app/builder/studio/participant-add-target";
import type { StudioRankingEditor } from "../src/app/builder/studio/_ranking/studio-ranking-editor";
import type { MatrixSession } from "../src/app/builder/studio/_matrix/studio-matrix-session";
import { bindLibrary } from "../src/app/builder/work-session-headers";

const model = {id:"fixture:model",name:"同名",provider:"合成甲",details:{version:"fixture-v2"}};
const harness = {id:"fixture:harness",name:"同名",provider:"合成乙"};
const a = {...selectedParticipantMember(model,{category:"language",effort:"max"}),role:"生成"};
const h = {...selectedParticipantMember(harness,{category:"harness",effort:null}),role:"执行"};
function step(rowId="added-1",id="entrant-1"): ParticipantAdd {
  return {rowId,participant:readBenchmarkParticipant({schema:1,id,displayName:"同名",mode:"sequence",members:[h,a]}),score:0,enrolled:[]};
}
const original=readDataset(JSON.stringify({title:"合成单榜",source:"原单项来源",sourceUrl:"#",metric:"得分",
  models:[{rowId:"old-a",name:"同名",provider:"合成甲",score:7,cost:1,publicApi:true}]}));
function fixture():MatrixDraft{
  const d=readMatrixFile(JSON.stringify({kind:"matrix",title:"合成矩阵",description:"合成",source:"原输入",referenceUrl:"#",measures:[
    {label:"得分",format:"number",better:"higher",scale:"linear",reversed:false},{label:"耗时",unit:"ms",format:"number",better:"lower",scale:"linear",reversed:true}],
    rows:[{name:"同名",provider:"合成甲",group:"甲",hidden:true,values:[0,null]},{name:"同名",provider:"合成乙",group:"乙",values:[null,4]}]}));
  return {...d,weights:[60,40],rowIds:["old-a","old-b"],columnIds:["score","time"],appearance:{...d.appearance,participation:{0:[1]}},presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]}};
}

test("picked catalog section and concrete tier define the member, not a search by display label or an evaluation record",()=>{
  assert.equal(a.kind,"model");assert.equal(h.kind,"harness");assert.equal(a.catalogId,model.id);assert.equal(a.effort,"max");
  assert.equal(a.version,"fixture-v2");assert.equal(h.version,null);assert.equal(a.endpoint,null);assert.equal(a.serviceTier,null);
  for(const category of ["agent","agent-config","historical","custom","unknown"])assert.throws(()=>selectedParticipantMember(model,{category,effort:"max"}),/具体卡/);
  assert.throws(()=>selectedParticipantMember({...model,family:{base:undefined,variants:[model]}},{category:"language",effort:null}));
  assert.throws(()=>selectedParticipantMember(model,undefined));assert.notEqual(benchmarkParticipantKey(step().participant),
    benchmarkParticipantKey({...step().participant,members:[a,h]}));
});
test("single ranking: exact independent IDs, explicit zero/manual measurement, no inherited score scope or citation",()=>{
  const before=JSON.stringify(original), s=step();
  const next=appendRankingParticipant(original,s),row=next.models[1];
  assert.equal(JSON.stringify(original),before);assert.deepEqual(next.models[0],original.models[0]);assert.equal(next.source,original.source);
  assert.equal(row.score,0);assert.equal(row.cost,null);assert.equal(row.publicApi,null);assert.equal(row.ci,undefined);
  assert.equal(row.originalMeasurement?.source,manualSource);assert.equal(row.originalMeasurement?.sourceUrl,"#");assert.ok(confirmsRankingParticipant(row,s));
  assert.ok(confirmsRankingParticipant(readDataset(JSON.stringify(next)).models[1],s));
  for(const score of [null,NaN,Infinity,1e10])assert.throws(()=>appendRankingParticipant(original,{...s,score}),/实际分数/);
  assert.throws(()=>appendRankingParticipant(next,s),/已存在/);assert.throws(()=>appendRankingParticipant(next,{...s,rowId:"another"}),/已存在/);
  const t=step("added-2","entrant-2");t.participant={...t.participant,members:[a,h]};
  const two=appendRankingParticipant(next,t);assert.deepEqual(two.models.map(r=>[r.rowId,r.name,r.score]),[["old-a","同名",7],["added-1","同名",0],["added-2","同名",0]]);
  assert.notEqual(benchmarkParticipantKey(two.models[1].participant!),benchmarkParticipantKey(two.models[2].participant!));
});
test("ordinary matrix: append only, explicit enrolled-but-missing vs not-enrolled, including formerly implicit all",()=>{
  const d=fixture(),before=serializeMatrixFile(d),s={...step(),score:null,enrolled:[0]};
  const n=appendMatrixParticipant(d,s),copy=readMatrixFile(serializeMatrixFile(n));
  assert.equal(serializeMatrixFile(d),before);assert.deepEqual(copy.rowIds,["old-a","old-b","added-1"]);
  assert.deepEqual(copy.spec.rows.slice(0,2),d.spec.rows);assert.deepEqual(copy.spec.rows[2].values,[null,null]);
  assert.deepEqual(copy.appearance.participation,{0:[1,2],1:[0,1]});assert.deepEqual(copy.weights,d.weights);assert.deepEqual(copy.columnIds,d.columnIds);
  assert.deepEqual(copy.spec.rows[2].participant,s.participant);
  assert.deepEqual(appendMatrixParticipant(d,{...s,enrolled:[0,1]}).appearance.participation,{0:[1,2]});
  assert.deepEqual(appendMatrixParticipant(d,{...s,enrolled:[]}).appearance.participation,{0:[1],1:[0,1]});
  for(const bad of [[0,0],[-1],[2]])assert.throws(()=>appendMatrixParticipant(d,{...s,enrolled:bad}));
  assert.throws(()=>appendMatrixParticipant({...d,rowIds:undefined},s),/稳定行/);assert.throws(()=>appendMatrixParticipant(n,s),/已存在/);
  assert.throws(()=>appendMatrixParticipant(d,{...s,score:0}),/原值均从缺测/);
});
test("ordinary target ports: binding ABA and cancel dispatch nothing; verified receipt is required and ambiguous attempts do not auto-retry",async()=>{
  const library="synthetic-A";bindLibrary(library);
  try{
    let d=original,puts=0,deny=false;
    const scope={library,id:"synthetic-ranking",version:1};
    const editor={activeBoard:{id:scope.id},currentDataset:()=>d,numberScope:()=>scope,hasUnsavedData:()=>false,hasPendingWrites:()=>false,
      commitParticipantAdd:async (op:ParticipantAdd,action:{edit?:{before:typeof d;after:typeof d}},live:()=>boolean)=>{
        assert.equal(live(),true);puts++;if(deny)throw new Error("未确认");const next=appendRankingParticipant(d,op);action.edit={before:d,after:next};d=next;return "saved";
      }} as unknown as StudioRankingEditor;
    let t=rankingParticipantTarget(editor);await assert.rejects(t.save(step(),()=>false),/已变化/);assert.equal(puts,0);
    bindLibrary("synthetic-B");bindLibrary(library);await assert.rejects(t.save(step(),()=>true),/已变化/);assert.equal(puts,0);
    t=rankingParticipantTarget(editor);deny=true;await assert.rejects(t.save(step(),()=>true),ParticipantReceiptUnclear);
    await assert.rejects(t.save(step(),()=>true),ParticipantReceiptUnclear);assert.equal(puts,1);assert.equal(d,original);
    deny=false;t=rankingParticipantTarget(editor);assert.match(await t.save(step(),()=>true),/已核实/);assert.equal(puts,2);
    assert.ok(confirmsRankingParticipant(d.models[1],step()));
    let m=fixture(),mp=0,hold=false;
    const state={currentDraft:()=>m,joined:{id:"synthetic-matrix",library,version:1},slotGeneration:{current:2},draftId:"synthetic-matrix",
      saveStatus:{state:"saved"},get saved(){return {draft:m,issue:null};},
      commitDraft:async(next:MatrixDraft,check:()=>void)=>{if(hold){bindLibrary("synthetic-B");bindLibrary(library);}check();mp++;m=next;return true;}} as unknown as MatrixSession;
    const ms={...step(),score:null,enrolled:[1]};let mt=matrixParticipantTarget(state);
    await assert.rejects(mt.save(ms,()=>false),/已变化/);assert.equal(mp,0);
    hold=true;await assert.rejects(mt.save(ms,()=>true),ParticipantReceiptUnclear);assert.equal(mp,0);
    hold=false;mt=matrixParticipantTarget(state);assert.match(await mt.save(ms,()=>true),/已核实/);assert.equal(mp,1);
    assert.deepEqual(m.appearance.participation,{0:[1]});assert.deepEqual(m.spec.rows[2].values,[null,null]);
  }finally{bindLibrary(undefined);}
});
