import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {benchmarkParticipantKey,readBenchmarkParticipant} from "../src/shared/benchmark-participant";
import {readMatrixFile,serializeMatrixFile,type MatrixDraft} from "../src/shared/matrix-document";
import {defaultMatrixPresentation} from "../src/shared/matrix-presentation";
import {fixedCopyIntent,fixedCopyTokens,projectFixedCopy} from "../src/shared/participant-fixed-copy";
import {fixedMatrixSource} from "../src/shared/participant-fixed-source";
import type {FixedPin,FixedSource} from "../src/shared/participant-fixed-side";
import {readGainClaim} from "../src/shared/participant-gain";
import {gainOptionsByHashes} from "../src/shared/participant-gain-source";
import {currentGainWork,gainWorkIntent,gainWorkTokens,projectGainWork} from "../src/shared/participant-gain-work";
import {gainWorkSource} from "../src/shared/participant-gain-work-source";
import {derivedHandoffByteLimit,readPrivateDerivedHandoff,readPrivateDerivedHandoffSync,writePrivateDerivedHandoff,
  type DerivedHandoffRevision,type DerivedHandoffSource} from "../src/shared/private-derived-handoff";
import {readDataset} from "../src/shared/ranking";
import {normalizeDocument,readPortable} from "../src/shared/work-items";
import {fixture} from "./m19-combination-gain-fixture";
import {preparePrivateHandoffCreate} from "../src/backend/work-library/private-derived-handoff";
import {handoffMarkdownScope, publishedMatrixMarkdown} from "../src/app/builder/studio/_matrix/matrix-publication";
import {nativeMatrixFigureColumnKey, framePresets} from "../src/shared/figure-frame";
import {withFigureFrame} from "../src/shared/figure-style";

const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
const recipeHashes=(src:FixedSource)=>new Map(src.roster.map(r=>{
  const k=benchmarkParticipantKey(r.participant);return [k,hash(k)] as const;
}));
const document=(draft:MatrixDraft)=>normalizeDocument("matrix",serializeMatrixFile(draft));
const archiveSource=(pin:FixedPin,body:object)=>({...pin,bodyJson:JSON.stringify(body)});
const rev=(id:string,version:number,draft:MatrixDraft):DerivedHandoffRevision=>({id,version,document:document(draft)});
function edited(created:DerivedHandoffRevision){
  const d=readMatrixFile(created.document);
  return rev(created.id,4,{...d,spec:{...d.spec,title:"同事编辑前的当前稿",rows:d.spec.rows.map((r,i)=>i===0?{...r,values:[1.25]}:r)}});
}
function fixed(){
  const pin:FixedPin={library:"synth-lib-A",id:"origin-matrix",kind:"matrix",version:9};
  const a=readBenchmarkParticipant(fixture.entrants.HA);
  const who=(id:string,model:string)=>readBenchmarkParticipant({...a,id,members:a.members.map((m,i)=>i===1?{...m,catalogId:model}:m)});
  const rows=[a,a,who("b","B"),who("c","C"),who("d","D")].map((participant,i)=>({name:"同名",provider:"合成",values:[[17,15,0,null,9][i]],participant}));
  const m=readMatrixFile(JSON.stringify({kind:"matrix",title:"原矩阵",description:"合成",source:"合成",referenceUrl:"#",
    measures:[{label:"耗时",unit:"ms",format:"number",better:"lower",scale:"linear",reversed:false}],rows}));
  const ids=["r17","r15","r0","r-missing","r-not-entered"];
  const wire=document({...m,rowIds:ids,columnIds:["time"],presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]},
    appearance:{...m.appearance,participation:{0:[0,1,2,3]}}});
  const source=archiveSource(pin,{kind:"matrix",id:pin.id,document:wire}),data=fixedMatrixSource(readMatrixFile(wire),pin);
  const sel={anchorRowId:"r17",slot:0 as const,columnId:"time",picks:[{participantId:a.id,sourceRowId:"r15",runId:"r15"}]},title="固定侧原稿";
  const seed=hash(fixedCopyIntent(data,sel,title).input),created=rev(fixedCopyTokens(seed).id,1,projectFixedCopy(data,sel,title,seed,recipeHashes(data)));
  return {source,created,current:edited(created)};
}
function gain(){
  const pin:FixedPin={library:"synth-lib-A",id:"origin-ranking",kind:"ranking",version:5};
  const assay={benchmark:"合成基准",version:"v1",split:"测试集",taskSet:"同组题",samples:"pool-40",sampleCount:40,
    metric:"正确率",unit:"%",better:"higher",aggregation:"逐题平均",protocol:"合成协议v1",quantity:"score"};
  const rows=[fixture.entrants.A,fixture.entrants.HA].map((p,i)=>{const participant=readBenchmarkParticipant(p),score=i?17:0;
    return {rowId:"rank-"+i,name:"同名",provider:"合成",score,cost:null,publicApi:null,participant,originalMeasurement:{
      score,cost:null,source:"作者登记",sourceUrl:"#",participant,evaluation:{dataset:assay.benchmark,datasetVersion:assay.version,
      task:assay.taskSet,date:"2026-01-01",sampleRef:assay.samples,sampleCount:40,modelVersion:"1"}}};});
  const dataset=readDataset(JSON.stringify({title:"原榜",metric:"正确率",source:"合成",sourceUrl:"#",models:rows}));
  const body={id:pin.id,updatedAt:"2026-01-01T00:00:00Z",dataset,customColors:{}};
  const source=archiveSource(pin,body),data=gainWorkSource(pin,body),hashes=recipeHashes(data.source);
  const [a,b]=gainOptionsByHashes(data,hashes).map(o=>readGainClaim({level:"author",record:{...o.record,value:o.value},assay,
    scope:"result",measurementRef:"合成记录 "+o.record.run}));
  const sheet={title:"明确的作者声明",baseline:a,combination:b},seed=hash(gainWorkIntent(data,sheet,hashes).input);
  const created=rev(gainWorkTokens(seed).id,1,projectGainWork(data,sheet,seed,hashes));
  return {source,created,current:edited(created),hashes};
}
const put=(s:DerivedHandoffSource,c:DerivedHandoffRevision,n:DerivedHandoffRevision)=>writePrivateDerivedHandoff(s,c,n,hash);
function resign(file:unknown){
  const rest=JSON.parse(JSON.stringify(file));delete rest.checksum;
  return JSON.stringify({...rest,checksum:hash(JSON.stringify(rest))});
}
test("single-work private handoff: original, created and later edits remain exact; sync/async readers agree; generic import stays closed",async()=>{
  for(const make of [fixed,gain]){
    const {source,created,current}=make();
    for(const head of [created,current]){
      const text=await put(source,created,head),a=await readPrivateDerivedHandoff(text,async v=>hash(v)),b=readPrivateDerivedHandoffSync(text,hash);
      assert.deepEqual(a,b);assert.equal(a.canonical,text);assert.deepEqual(a.file.sourceRevision,source);
      assert.deepEqual(a.file.created,created);assert.deepEqual(a.file.current,head);assert.throws(()=>readPortable(text));
    }
  }
  const f=fixed(),rows=readMatrixFile(f.created.document).fixedSideOrigin!.rows;
  assert.deepEqual(rows.map(r=>[r.run,r.state,r.originalValue]),[["r15","registered",15],["r0","registered",0],["r-missing","missing",null],["r-not-entered","not-entered",9]]);
  const g=gain(),a=readMatrixFile(g.created.document),b=readMatrixFile(g.current.document);
  assert.deepEqual(a.spec.rows.map(r=>r.values[0]),[0,17]);assert.deepEqual(b.spec.rows.map(r=>r.values[0]),[1.25,17]);
  assert.equal(currentGainWork(a,g.hashes)?.result.kind,"delta");assert.notEqual(currentGainWork(b,g.hashes)?.result.kind,"delta");
});
test("source reprojection rejects mismatched pins, run, recipe and original number even after checksum is recomputed; N=1 cannot smuggle later edits",async()=>{
  for(const {source,created,current} of [fixed(),gain()]){
    await assert.rejects(put({...source,version:source.version+1},created,current));
    await assert.rejects(put({...source,library:"other-library"},created,current));
    await assert.rejects(put(source,created,{...current,id:"other-work"}));
    await assert.rejects(put(source,created,{...current,version:1}));
    await assert.rejects(put(source,{...created,version:2},current));
    const {file}=readPrivateDerivedHandoffSync(await put(source,created,current),hash);
    const raw=JSON.parse(created.document);raw.spec.rows[0].values[0]=123;
    assert.throws(()=>readPrivateDerivedHandoffSync(resign({...file,created:{...created,document:JSON.stringify(raw,null,2)}}),hash));
  }
  const f=fixed(),b=JSON.parse(f.source.bodyJson),mat=JSON.parse(b.document);
  mat.spec.rows[1].values[0]=17;
  await assert.rejects(put({...f.source,bodyJson:JSON.stringify({...b,document:JSON.stringify(mat)})},f.created,f.current));
  const raw=JSON.parse(f.created.document);
  raw.fixedSideOrigin.choice.picks[0].runId="r17";raw.fixedSideOrigin.rows[0].run="r17";
  await assert.rejects(put(f.source,{...f.created,document:JSON.stringify(raw)},f.current));
  const g=gain(),gb=JSON.parse(g.source.bodyJson);
  for(const field of [gb.dataset.models[1].participant,gb.dataset.models[1].originalMeasurement.participant])
    field.members[1].effort="low";
  await assert.rejects(put({...g.source,bodyJson:JSON.stringify(gb)},g.created,g.current));
  const gc=JSON.parse(g.current.document);gc.gainOrigin.baseline.measurementRef="另一作者声明";
  await assert.rejects(put(g.source,g.created,{...g.current,document:JSON.stringify(gc)}));
});
test("strict two-work archive: foreign payloads, nested unknowns, duplicate fields and oversized UTF-8 reject without normalizing or truncating",async()=>{
  const f=fixed(),g=gain(),text=await put(f.source,f.created,f.current),{file}=readPrivateDerivedHandoffSync(text,hash);
  assert.throws(()=>readPrivateDerivedHandoffSync(JSON.stringify({...file,checksum:"0".repeat(64)}),hash));
  for(const changed of [{...file,thirdWork:{}},{...file,current:undefined},{...file,created:undefined},
    {...file,sourceRevision:{...file.sourceRevision,extra:{id:"third"}}},{...file,current:{...file.current,sourceRevision:123}}])
    assert.throws(()=>readPrivateDerivedHandoffSync(resign(changed),hash));
  assert.throws(()=>readPrivateDerivedHandoffSync(text.replace('{"type":','{"\\u0074ype":"duplicate","type":'),hash));
  const merged={...JSON.parse(g.source.bodyJson),thirdWork:{id:"unrelated"}};
  await assert.rejects(put({...g.source,bodyJson:JSON.stringify(merged)},g.created,g.current));
  const deep=JSON.parse(g.source.bodyJson);deep.dataset.models[0].otherWork={id:"unrelated"};
  await assert.rejects(put({...g.source,bodyJson:JSON.stringify(deep)},g.created,g.current));
  await assert.rejects(put({...g.source,bodyJson:g.source.bodyJson.replace('{"id":','{"id":"stale","id":')},g.created,g.current));
  const raw=JSON.parse(f.current.document);raw.spec.rows[0].archive={id:"third"};
  await assert.rejects(put(f.source,f.created,{...f.current,document:JSON.stringify(raw)}));
  const foreign=JSON.parse(f.source.bodyJson);foreign.document=f.created.document;
  await assert.rejects(put({...f.source,bodyJson:JSON.stringify(foreign)},f.created,f.current));
  assert.throws(()=>readPrivateDerivedHandoffSync("界".repeat(Math.ceil(derivedHandoffByteLimit/3)),hash),/8 MiB/);
});

test("receiver Markdown shares only selected visible current cells, never a frozen delta, unselected ranking or archive", async () => {
  const f = gain(), archive = await put(f.source, f.created, f.created);
  const saved = preparePrivateHandoffCreate({archive, archiveSha256:hash(archive), nonce:"1".repeat(32), confirmPrivate:true}, "colleague-B");
  const original = readMatrixFile(saved.body.document);
  const draft = readMatrixFile(document({...original, spec:{...original.spec, selection:[1],
    description:"private-original-description", source:"private-original-source", referenceUrl:"https://example.test/private-origin",
    rows:original.spec.rows.map((r,i)=>({...r,name:i?"选中组合":"未选哨兵",values:[i?2.125:0]}))}}));
  const view = {...draft.presentation!,showAverage:true};
  assert.deepEqual(draft.spec.selection,[1]);
  assert.deepEqual(handoffMarkdownScope(draft,view)?.rows,[1]);
  const text = publishedMatrixMarkdown(draft,view);
  assert.match(text,/选中组合/); assert.match(text,/2.125%/); assert.match(text,/登记单位：%/); assert.match(text,/未连接原库或独立实测/);
  for (const secret of ["未选哨兵","private-original","private-origin","加权综合分","原测次",f.source.id,"local-A","实验-甲",saved.id])
    assert.equal(text.includes(secret),false,secret);
  assert.equal(currentGainWork(draft,f.hashes)?.result.kind,"blocked");
  assert.equal(draft.privateHandoff?.archive,archive);
  const hidden = {...draft,spec:{...draft.spec,rows:draft.spec.rows.map((r,i)=>({...r,hidden:i===1}))}};
  for(const empty of [hidden,{...draft,spec:{...draft.spec,selection:[]}}]) {
    assert.equal(handoffMarkdownScope(empty,view)?.rows.length,0);
    assert.throws(()=>publishedMatrixMarkdown(empty,view),/没有可复制的可见行/);
  }
  const noPick={...draft,spec:{...draft.spec,selection:undefined}};
  assert.deepEqual(handoffMarkdownScope(noPick,view)?.rows,[0,1]);
  assert.match(publishedMatrixMarkdown(noPick,view),/未选哨兵/);
  assert.equal(handoffMarkdownScope(readMatrixFile(f.created.document),view),undefined);
});
test("private handoff Markdown keeps selected zero, missing and not-entered distinct even in weighted view; no hidden columns", async () => {
  const f=fixed(),archive=await put(f.source,f.created,f.created);
  const saved=preparePrivateHandoffCreate({archive,archiveSha256:hash(archive),nonce:"2".repeat(32),confirmPrivate:true},"colleague-C");
  const d=readMatrixFile(saved.body.document),draft={...d,spec:{...d.spec,selection:[3,2,1],
    rows:d.spec.rows.map((r,i)=>({...r,name:["保密十五","已选真零","已选缺测","已选未参"][i]}))}};
  const view={...d.presentation!,viewMode:"weighted-bar" as const,showAverage:true};
  assert.deepEqual(handoffMarkdownScope(draft,view)?.rows,[1,2,3]);
  const text=publishedMatrixMarkdown(draft,view);
  assert.match(text,/已选真零[^\n]*\| 0 \|/); assert.match(text,/已选缺测[^\n]*\| — \|/);
  assert.match(text,/已选未参[^\n]*\| 未参评 \|/);
  assert.doesNotMatch(text,/保密十五|加权综合分|\| 9 \||\| 15 \|/);
  const key=nativeMatrixFigureColumnKey(draft.columnIds![0],draft.spec.measures[0])!;
  const none={...view,figureStyle:withFigureFrame(undefined,{...framePresets[0].frame,rankColumns:[{key,hidden:true}]})};
  assert.equal(handoffMarkdownScope(draft,none)?.columns.length,0);assert.throws(()=>publishedMatrixMarkdown(draft,none),/所有指标列均已隐藏/);
  assert.equal(draft.privateHandoff?.archive,archive);
});

test("private handoff Markdown binds a selected observation to its own public caption even when entrant and row name match",async()=>{
  const f=fixed(),archive=await put(f.source,f.created,f.current);
  const out=preparePrivateHandoffCreate({archive,archiveSha256:hash(archive),nonce:"4".repeat(32),confirmPrivate:true},"synthetic-B");
  const base=readMatrixFile(out.body.document),p=base.spec.rows[0].participant!;
  const input={...base,spec:{...base.spec,selection:[0],rows:base.spec.rows.map((r,i)=>i>1?r:{...r,name:"同名",hidden:i===1,
    participant:{...p,members:p.members.map((m,j)=>j!==0?m:{...m,name:i?"已隐藏行专有代称":"所选行代称"})}})}};
  const cold=readMatrixFile(document(input));
  assert.equal(cold.spec.rows[0].participant?.id,cold.spec.rows[1].participant?.id);
  assert.equal(cold.spec.rows[0].name,cold.spec.rows[1].name);
  const markdown=publishedMatrixMarkdown(cold,cold.presentation!);
  assert.match(markdown,/所选行代称/);
  assert.doesNotMatch(markdown,/已隐藏行专有代称/);
  assert.equal(cold.privateHandoff?.archive,archive);
  assert.deepEqual(handoffMarkdownScope(cold,cold.presentation!)?.rows,[0]);
});
