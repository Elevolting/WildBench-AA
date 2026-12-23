import {test} from "node:test";
import {combinationPublicationClient, CombinationPublicationUnconfirmed} from "../src/app/builder/studio/combination-publication-client";
import {bindLibrary} from "../src/app/builder/work-session-headers";
import {createHash} from "node:crypto";
import type {WorkSummary} from "../src/shared/work-library";
import assert from "node:assert/strict";
import {defaultPresentation} from "../src/shared/ranking-presentation";
import {readPublicMeasurements} from "../src/shared/matrix-public-sources";
import {projectCombinationRanking,recomputeCombinationRanking,decodeCombinationRanking,combinationRankingBody,frozenCombinationRankingMatchesSource} from "../src/shared/participant-ranking-publication";
import {readPublicComposition} from "../src/shared/public-participant";
import {publishRankingBoard,recomputeRanking} from "../src/shared/ranking-publication-snapshot";
import type {JsonObject} from "../src/shared/document-json";

const model={kind:"model",catalogId:"private-catalog-model",name:"同名模型",provider:"私有成员资料厂商",role:"生成",version:"1",endpoint:"private-endpoint-A",effort:"high",serviceTier:null,configuration:"private-config-A"};
const h={...model,kind:"harness",catalogId:"private-catalog-harness",name:"合成工具",role:"调度",version:"2",effort:null};
const conf=(id:string,alternative=false)=>({schema:1,id,displayName:"合成组合",mode:"sequence",members:[h,{...model,endpoint:alternative?"private-endpoint-B":model.endpoint}]});
const c1=conf("private-entrant-1"),c2=conf("private-entrant-2",true);
const row=(rowId:string,value:number,participant:typeof c1)=>({rowId,name:"同名方案",provider:"编辑者已选厂商",endpoint:"private-row-endpoint",score:value,cost:null,publicApi:null,
  participant,originalMeasurement:{score:value,cost:null,source:"私有引用文字不能带出",sourceUrl:"https://bench.example.org/public",participant,
    evaluation:{dataset:"公开评测",datasetVersion:"v1",task:"合成任务",date:"2026-01-01",sampleCount:40,sampleRef:"private-sample-ref",modelVersion:"1"}}});
const original=()=>({id:"private-work",updatedAt:"2026-01-01T00:00:00.000Z",customColors:{},studioPresentation:{...defaultPresentation,comparison:{left:"private-row-1",right:"private-row-2"}},
  dataset:{title:"组合公开效果",metric:"原始得分",source:"private-source-text",sourceUrl:"#",studioPreview:{view:"index",scoreSuffix:" ms"},
    models:[row("private-row-1",0,c1),row("private-row-2",7,c2),{...row("private-row-3",999,c1),name:"已隐藏不能进入发布",hidden:true}]}
});
const json=(obj:unknown):JsonObject=>JSON.parse(JSON.stringify(obj));
test("neutral identifiers precede selection; same names keep public roles/ordering, zero, chosen PK, citations default off",()=>{
  const originalBody=original(),body=json(originalBody),snap=projectCombinationRanking(body),wire=combinationRankingBody(snap);
  assert.equal(snap.schema,5);assert.deepEqual(snap.rows.map(r=>[r.id,r.value,r.rank,r.variant]),[["p2",7,1,2],["p1",0,2,1]]);
  assert.deepEqual(snap.pk,{left:"p1",right:"p2"});assert.deepEqual(snap.metric,{id:"c1",label:"原始得分",better:"higher",displaySuffix:" ms"});
  assert.deepEqual(snap.rows[0].composition?.members.map(m=>[m.kind,m.name,m.role,m.version,m.effort,m.serviceTier]),[["harness","合成工具","调度","2",null,null],["model","同名模型","生成","1","high",null]]);
  assert.equal(snap.sourcePolicy,"none");assert.equal(snap.citations.length,0);assert.equal(snap.valueBasis,"author-registered-not-independently-verified");
  assert.doesNotMatch(wire,/private-|私有引用|私有成员|已隐藏|example\.org|sampleRef|configuration|endpoint|catalogId|rowId/);assert.deepEqual(decodeCombinationRanking(wire),snap);
  const edit=original();edit.dataset.models[1].score=8;const shown=projectCombinationRanking(json(edit),true);assert.equal(shown.sourcePolicy,"eligible-public-citations");
  assert.deepEqual(shown.rows.map(r=>[r.id,r.value,r.status]),[["p2",8,"edited-value"],["p1",0,"author-value"]]);
  assert.deepEqual(shown.citations.map(r=>[r.rowId,r.columnId,r.handEdited]),[["p2","c1",true],["p1","c1",false]]);
  assert.deepEqual(shown.citations,readPublicMeasurements(shown.citations,["p1","p2"],["c1"]));assert.doesNotMatch(JSON.stringify(shown.citations),/private-|私有/);
  assert.throws(()=>publishRankingBoard(body,true));assert.equal(frozenCombinationRankingMatchesSource(body,wire),true);
  const hidden=original();hidden.dataset.models[1]={...hidden.dataset.models[1],hidden:true};const partial=projectCombinationRanking(json(hidden));assert.deepEqual(partial.rows.map(r=>[r.id,r.variant]),[["p1",1]]);assert.equal(partial.pk,null);
  assert.throws(()=>projectCombinationRanking(json({...originalBody,dataset:{...originalBody.dataset,models:[]}})));
  assert.deepEqual(json(originalBody),body);
});
test("only matching entrant AND recipe can contribute an opt-in public citation; a removed binding is not presented as a plain measured model",()=>{
  const base=original(),x=base.dataset.models[0];const orphan={...x,participant:undefined};
  const drift={...base.dataset.models[1],participant:{...c2,members:[h,{...model,effort:"low"}]}};
  const result=projectCombinationRanking(json({...base,dataset:{...base.dataset,models:[orphan,drift]}}),true);
  assert.deepEqual(result.rows.map(r=>[r.id,r.status,!!r.composition]),[["p2","identity-unmatched",true],["p1","historical-composition-withheld",false]]);
  assert.equal(result.citations.length,0);const clones=original(),peer={...clones.dataset.models[0],participant:{...c1,id:"different-id-same-recipe"}};
  assert.equal(projectCombinationRanking(json({...clones,dataset:{...clones.dataset,models:[peer]}}),true).citations.length,0);
  const badUrl=original();badUrl.dataset.models[1].originalMeasurement.sourceUrl="https://bench.example.org/record?signature=private";
  assert.deepEqual(projectCombinationRanking(json(badUrl),true).citations.map(c=>c.rowId),["p1"]);
  const unsafe=original();unsafe.dataset.models[0].participant={...c1,members:[{...h,name:"https://internal.example.org/private"},model]};
  assert.throws(()=>projectCombinationRanking(json(unsafe)));const plain=original(),legacy={...plain.dataset.models[0],rowId:"legacy",participant:undefined,originalMeasurement:undefined};
  const legacyDoc=json({...plain,dataset:{...plain.dataset,models:[legacy]}});const old=publishRankingBoard(legacyDoc,false);assert.equal(old.schema,3);assert.deepEqual(recomputeRanking(old),[0]);assert.throws(()=>projectCombinationRanking(legacyDoc));
});
test("strict public recomputation rejects extra keys, impossible ranks, order, source/PK leaks; a self-consistent alternate role still fails exact revision reprojection",()=>{
  const src=json(original()),snapshot=projectCombinationRanking(src,true),strict=(s:unknown)=>assert.throws(()=>recomputeCombinationRanking(s));
  const one=snapshot.rows[0],two=snapshot.rows[1],pair=one.composition!;strict({...snapshot,rows:[one,{...two,id:one.id}]});strict({...snapshot,rows:[one,{...two,rank:1}]});strict({...snapshot,rows:[two,one]});
  strict({...snapshot,pk:{left:"p1",right:"p3"}});strict({...snapshot,sourcePolicy:"none"});strict({...snapshot,extra:0});
  strict({...snapshot,rows:[{...one,composition:{...pair,endpoint:"do-not-store"}},two]});strict({...snapshot,citations:[{...snapshot.citations[0],rowId:"p3"}]});
  strict({...snapshot,rows:[one,{...two,score:null}]});assert.throws(()=>readPublicComposition({...pair,members:[{...pair.members[0],catalogId:"x"},pair.members[1]]}));
  const altered={...snapshot,rows:[{...one,composition:{...pair,members:pair.members.map((m,i)=>i?m:{...m,role:"另一职责"})}},two]};
  const changed=combinationRankingBody(altered);assert.deepEqual(decodeCombinationRanking(changed),altered);assert.equal(frozenCombinationRankingMatchesSource(src,changed),false);
  const reordered={...snapshot,rows:[{...one,composition:{...pair,members:[...pair.members].reverse()}},two]};assert.equal(frozenCombinationRankingMatchesSource(src,combinationRankingBody(reordered)),false);
  const wire=combinationRankingBody(snapshot);assert.throws(()=>decodeCombinationRanking(wire+"\n"));assert.throws(()=>decodeCombinationRanking(wire.replace('"schema":5','"schema":5,"schema":5')));
  const tie=original();tie.dataset.models[1].score=0;const tied=projectCombinationRanking(json(tie));assert.deepEqual(tied.rows.map(r=>[r.id,r.rank]),[["p1",1],["p2",1]]);
  const low=projectCombinationRanking(json({...tie,dataset:{...tie.dataset,sortDirection:"asc",models:[...original().dataset.models]}}));assert.deepEqual(low.rows.map(r=>[r.id,r.rank]),[["p1",1],["p2",2]]);
});

test("ordinary combination publication client requires the selected preview and one POST; lost ACK reads only",async t=>{
  const library="synthetic-public",id="private-work",head=1,target:WorkSummary={id,kind:"ranking",version:head,title:"合成",updatedAt:"2026-01-01T00:00:00.000Z",count:2,trashed:false,lastOpened:null};
  const oldFetch=globalThis.fetch,oldStorage=Object.getOwnPropertyDescriptor(globalThis,"localStorage"),pending=new Map<string,string>();
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:(k:string)=>pending.get(k)??null,setItem:(k:string,v:string)=>pending.set(k,v),removeItem:(k:string)=>pending.delete(k)}});
  bindLibrary(library);t.after(()=>{bindLibrary();globalThis.fetch=oldFetch;if(oldStorage)Object.defineProperty(globalThis,"localStorage",oldStorage);else Reflect.deleteProperty(globalThis,"localStorage");});
  const source=json(original()),snapshot=projectCombinationRanking(source,false),eligible=projectCombinationRanking(source,true),sha=(s:unknown)=>createHash("sha256").update(combinationRankingBody(s)).digest("hex");
  const digest=sha(snapshot),record={library,schema:13,id,version:head,digest,publishedAt:"2026-01-01T00:00:00.000Z",edition:1,snapshot,confirmation:{library,expectedDigest:digest,expectedSchema:12,includePublicSources:false,confirmLocal:true,confirmUpgrade:true}};
  let posts=0,exists=false,commit=true,wrongDigest=false;const paths:string[]=[];
  const response=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers:{"Content-Type":"application/json"}});
  globalThis.fetch=async (input,init)=>{
    const u=new URL(String(input),"http://synthetic.local"),method=init?.method??"GET";paths.push(method+" "+u.pathname+u.search);
    assert.equal(new Headers(init?.headers).get("X-WildBench-Library"),library);
    if(method==="POST"){
      posts++;assert.deepEqual(JSON.parse(String(init!.body)),{library,workId:id,baseVersion:1,expectedSchema:12,expectedDigest:digest,includePublicSources:false,confirmLocal:true,confirmUpgrade:true});
      if(commit)exists=true;throw new Error("synthetic lost response");
    }
    if(u.pathname.endsWith("/preview/1")){const include=u.search==="?sources=eligible",s=include?eligible:snapshot;return response({library,schema:12,id,version:head,digest:wrongDigest?"0".repeat(64):sha(s),includePublicSources:include,snapshot:s});}
    if(u.pathname.endsWith("/"+id+"/1"))return exists?response(record):response({error:"NOT_FOUND"},404);
    return response({library,schema:exists?13:12,id,publications:exists?[{version:head,digest,publishedAt:record.publishedAt,edition:1}]:[]});
  };
  const client=combinationPublicationClient(library,target,()=>true);
  assert.deepEqual(await client.list(),[]);const approved=await client.preview(false);assert.deepEqual(approved.snapshot.citations,[]);
  assert.equal((await client.preview(true)).snapshot.citations.length,2);
  wrongDigest=true;await assert.rejects(client.preview(false));wrongDigest=false;
  const before=paths.length;assert.equal((await client.save(approved)).digest,digest);assert.equal(posts,1);assert.equal(pending.size,0);
  assert.deepEqual(paths.slice(before).map(p=>p.split(" ")[0]),["POST","GET","GET"]);
  const entry=(await client.list())[0];assert.equal(entry.version,1);
  await assert.rejects(client.read(1,{...entry,edition:2}));
  await assert.rejects(client.read(1,{...entry,publishedAt:"2026-01-02T00:00:00.000Z"}));
  await assert.rejects(client.read(1,{...entry,digest:"a".repeat(64)}));
  // If no confirmation is recoverable, retain the local marker and do not send another POST.
  exists=false;commit=false;await assert.rejects(client.save(approved),CombinationPublicationUnconfirmed);assert.equal(posts,2);assert.equal(pending.size,1);
  await assert.rejects(client.save(approved),CombinationPublicationUnconfirmed);assert.equal(posts,2);
  bindLibrary("synthetic-unrelated");const calls=paths.length;await assert.rejects(client.preview(false));assert.equal(paths.length,calls);
});
