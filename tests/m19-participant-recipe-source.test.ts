import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {participantRecipeSource} from "../src/app/builder/studio/participant-recipe-source";
import {rankingParticipantTarget,matrixParticipantTarget} from "../src/app/builder/studio/participant-add-target";
import {bindLibrary} from "../src/app/builder/work-session-headers";
import {apiPrefix} from "../src/shared/import-api";
import {readBenchmarkParticipant,benchmarkParticipantKey,type BenchmarkMember} from "../src/shared/benchmark-participant";
import {retainMeasurement} from "../src/shared/score-measurement";
import {normalizeDocument} from "../src/shared/work-items";
import {appendRankingParticipant,confirmsRankingParticipant} from "../src/shared/participant-add";
import {readDataset} from "../src/shared/ranking";
import {projectCombinationRanking,combinationRankingBody} from "../src/shared/participant-ranking-publication";
import {readMatrixFile,serializeMatrixFile} from "../src/shared/matrix-document";
import {defaultMatrixPresentation} from "../src/shared/matrix-presentation";
import {WorkStore} from "../src/backend/work-library/store";
import {createApi} from "../src/backend/api";
import {libraryIdentity} from "../src/backend/work-library/identity";
import {JoinedMatrices} from "../src/app/builder/studio/_matrix/joined-matrices";
import type {MatrixSession} from "../src/app/builder/studio/_matrix/studio-matrix-session";
import type {StudioRankingEditor} from "../src/app/builder/studio/_ranking/studio-ranking-editor";
const member=(key:string,role:string):BenchmarkMember=>({kind:"model",name:key,provider:"合成甲",role,catalogId:"fixture-"+key,
  version:"1",effort:"max",serviceTier:"std",endpoint:"private-node-"+key,configuration:"private-setting-"+key});
const A=member("A","生成"),B=member("B","复核"),H:BenchmarkMember={...member("H","执行"),kind:"harness"};
const entrant=(id:string,members=[H,A])=>readBenchmarkParticipant({schema:1,id,displayName:"同别名",mode:"sequence",members});
const row=(rowId:string,p=entrant(rowId+"-entrant"))=>({rowId,name:"同别名",provider:"合成甲",participant:p});
function dataset(){return readDataset(JSON.stringify({title:"合成单榜",source:"本地合成",sourceUrl:"#",metric:"分",
  models:[retainMeasurement({...row("old-A"),score:7,cost:3,taskMinutes:12,ci:1,publicApi:true},"合成原测","https://bench.example.org/synthetic"),{...row("old-B",entrant("other",[A,B])),score:0,cost:null,publicApi:null}]}));}

test("copied recipe is an explicit stable visible row choice on a pinned library; no source scores or private data appear in labels",()=>{
  const p=entrant("old"),same=entrant("copy",[H,{...A,endpoint:"private-other"}]),hidden={...row("hidden",entrant("hidden")),hidden:true};
  let valid=true;const rows=[hidden,row("red",p),row("green",same),row("repeat",p),{rowId:"pure",name:"同别名"}];
  const read=participantRecipeSource("joined",rows,()=>{if(!valid)throw Error("changed");})!;
  assert.deepEqual(read.choices.map(r=>r.rowId),["red","green","repeat"]);assert.equal(new Set(read.choices.map(r=>r.label)).size,3);
  assert.doesNotMatch(JSON.stringify(read.choices),/private-node|private-other|private-setting|fixture-|hidden|score/i);
  const seed=read.read("green");assert.deepEqual(Object.keys(seed),["displayName","mode","members"]);assert.deepEqual(seed.members,same.members);
  seed.members[0].role="新角色";assert.equal(same.members[0].role,"执行");assert.equal(read.read("green").members[0].role,"执行");
  for(const id of ["","hidden","pure","another"])assert.throws(()=>read.read(id));
  valid=false;assert.throws(()=>read.read("green"),/changed/);assert.equal(participantRecipeSource("",rows,()=>{}),undefined);
  assert.equal(participantRecipeSource("joined",[rows[1],rows[1]],()=>{}),undefined);
});
test("H+A(max) → H+A(low): ranking requires a freshly entered score, binds even 0 to a new object, and never edits its source",()=>{
  const lib="synthetic-A",id="ranking",d=dataset(),original=JSON.stringify(d);
  let version=1,dirty=false,live=d,joined=true;
  const host={activeBoard:{id},currentDataset:()=>live,numberScope:()=>joined?{library:lib,version,id}:undefined,
    hasPendingWrites:()=>false,hasUnsavedData:()=>dirty} as unknown as StudioRankingEditor;
  bindLibrary(lib);try{
    const t=rankingParticipantTarget(host,true);assert.equal(rankingParticipantTarget(host).recipes,undefined);
    const seed=t.recipes!.read("old-A");assert.deepEqual(seed.members.map(m=>m.name),["H","A"]);
    seed.members[1].effort="low";const entry={rowId:"new-row",participant:readBenchmarkParticipant({schema:1,id:"new-config",...seed}),enrolled:[],score:0};
    assert.throws(()=>appendRankingParticipant(d,{...entry,score:null}),/实际分数/);const next=readDataset(JSON.stringify(appendRankingParticipant(d,entry)));
    assert.deepEqual(next.models.slice(0,2),d.models);assert.equal(JSON.stringify(d),original);
    const n=next.models[2];assert.ok(confirmsRankingParticipant(n,entry));assert.equal(n.cost,null);assert.equal(n.ci,undefined);assert.equal(n.taskMinutes,undefined);
    assert.notEqual(benchmarkParticipantKey(n.participant!),benchmarkParticipantKey(d.models[0].participant!));
    assert.doesNotMatch(combinationRankingBody(projectCombinationRanking({id,dataset:JSON.parse(JSON.stringify(next))},false)),/private-node|private-setting|fixture-|new-config|old-A/);
    dirty=true;assert.throws(()=>t.recipes!.read("old-A"),/已变化/);dirty=false;version++;assert.throws(()=>t.recipes!.read("old-A"),/已变化/);version--;
    live={...d,title:"另一个标题"};assert.throws(()=>t.recipes!.read("old-A"),/已变化/);live=d;
    bindLibrary("synthetic-B");bindLibrary(lib);assert.throws(()=>t.recipes!.read("old-A"),/已变化/);
    assert.ok(rankingParticipantTarget(host,true).recipes!.read("old-A"));bindLibrary();joined=false;
    assert.equal(rankingParticipantTarget(host,true).recipes,undefined);
  }finally{bindLibrary();}
});
test("A→B edited to B→A becomes a new matrix row in the same joined SQLite; no old measured value, citation, participation or row key follows",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"m19-derive-"));let store=new WorkStore(dir);
  const lib=libraryIdentity(store).id,id="original-matrix",m=readMatrixFile(JSON.stringify({kind:"matrix",title:"两同名",source:"合成",description:"测试",referenceUrl:"#",
    measures:[{label:"分",unit:"分",format:"number",scale:"linear",better:"higher",reversed:false},{label:"时间",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:false}],
    rows:[{name:"同别名",group:"合成甲",provider:"合成甲",participant:entrant("original",[A,B]),values:[40,null]},{name:"同别名",group:"合成甲",provider:"合成甲",values:[0,12]}]}));
  const source=serializeMatrixFile({...m,rowIds:["origin","pure"],columnIds:["quality","time"],presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]},
    appearance:{...m.appearance,participation:{1:[1]},rowColorOverrides:{"row-0":"#dd8811"}}});
  store.save({id,baseVersion:0,operationId:"synthetic-original",body:{id,kind:"matrix",document:normalizeDocument("matrix",source)}});
  const first=store.get(id)!;let api=createApi({version:"local",buildId:"recipe-test"},store),puts=0;
  const f=globalThis.fetch;globalThis.fetch=async(raw,init)=>{const u=new URL(String(raw),"http://localhost");u.pathname=u.pathname.slice(apiPrefix.length);
    if(init?.method==="PUT")puts++;return api.request(u,init);};
  bindLibrary(lib);t.after(()=>{bindLibrary();globalThis.fetch=f;store.close();rmSync(dir,{recursive:true,force:true});});
  const j=await JoinedMatrices.open(lib,id),before=j.saved;let current=before.draft,slot=4;
  const state={joined:j,saved:before,draftId:id,slotGeneration:{get current(){return slot;}},currentDraft:()=>current,saveStatus:{state:"saved"},
    commitDraft:async(next:typeof current,guard:()=>void)=>{guard();current=(await j.save(id,current,j.prepare(next),undefined,undefined,guard)).draft;return true;}} as unknown as MatrixSession;
  const sourcePanel=matrixParticipantTarget(state,true),choice=sourcePanel.recipes!.read("origin");
  assert.equal(puts,0);assert.equal(j.version,1);assert.equal(matrixParticipantTarget(state).recipes,undefined);
  const step={rowId:"new-row",participant:readBenchmarkParticipant({schema:1,id:"new-entrant",...choice,members:[choice.members[1],choice.members[0]]}),enrolled:[],score:null};
  slot++;assert.throws(()=>sourcePanel.recipes!.read("origin"),/已变化/);await assert.rejects(sourcePanel.save(step,()=>true));assert.equal(puts,0);
  const fresh=matrixParticipantTarget(state,true);assert.match(await fresh.save(step,()=>true),/已核实/);assert.equal(puts,1);
  const frozen=store.get(id)!;assert.equal(frozen.version,2);assert.deepEqual(store.history(id).find(r=>r.version===1)?.body,first.body);
  store.close();store=new WorkStore(dir);api=createApi({version:"local",buildId:"recipe-cold"},store);
  const cold=(await JoinedMatrices.open(lib,id)).saved.draft;assert.deepEqual(cold.rowIds,["origin","pure","new-row"]);
  assert.deepEqual(cold.spec.rows.slice(0,2),before.draft.spec.rows);assert.deepEqual(cold.spec.rows[2].values,[null,null]);
  assert.deepEqual(cold.spec.rows[2].participant?.members.map(m=>[m.name,m.role]),[["B","复核"],["A","生成"]]);
  assert.deepEqual(cold.appearance.participation,{0:[0,1],1:[1]});assert.deepEqual(cold.appearance.rowColorOverrides,{"row-0":"#dd8811"});
  assert.equal(cold.publicMeasurements,undefined);assert.equal(puts,1);
});
