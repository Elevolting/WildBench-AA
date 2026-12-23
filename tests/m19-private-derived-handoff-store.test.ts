import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApi } from "../src/backend/api";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { preparePrivateHandoffCreate } from "../src/backend/work-library/private-derived-handoff";
import { benchmarkParticipantKey,readBenchmarkParticipant } from "../src/shared/benchmark-participant";
import { readMatrixFile,serializeMatrixFile } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { fixedCopyIntent,fixedCopyTokens,projectFixedCopy } from "../src/shared/participant-fixed-copy";
import { fixedMatrixSource } from "../src/shared/participant-fixed-source";
import { gainOptionsByHashes } from "../src/shared/participant-gain-source";
import { gainWorkIntent,gainWorkTokens,projectGainWork,currentGainWork } from "../src/shared/participant-gain-work";
import { gainWorkSource } from "../src/shared/participant-gain-work-source";
import { readGainClaim } from "../src/shared/participant-gain";
import { readDataset } from "../src/shared/ranking";
import { normalizeDocument,readPortable,itemsRoute } from "../src/shared/work-items";
import { readPrivateDerivedHandoffSync } from "../src/shared/private-derived-handoff";
import { fixture } from "./m19-combination-gain-fixture";
import { galleryCombinationWorks,verifyGalleryCombination } from "../src/app/builder/chart-library/gallery-combination-open";
import type { workClient } from "../src/app/builder/studio/work-client";
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
const normal=(d:Parameters<typeof serializeMatrixFile>[0])=>normalizeDocument("matrix",serializeMatrixFile(d));
function seedFixed(store:WorkStore,library:string){
 const pin={library,id:"source-matrix",kind:"matrix" as const,version:1};const a=readBenchmarkParticipant(fixture.entrants.HA);
 const who=(id:string,model:string)=>readBenchmarkParticipant({...a,id,members:a.members.map((m,i)=>i===1?{...m,catalogId:model}:m)});
 const rows=[a,a,who("b","B"),who("c","C"),who("d","D")].map((participant,i)=>({name:"同名",provider:"合成",values:[[17,15,0,null,9][i]],participant}));
 const raw=readMatrixFile(JSON.stringify({kind:"matrix",title:"原矩阵",description:"合成",source:"合成",referenceUrl:"#",measures:[{label:"耗时",unit:"ms",format:"number",better:"lower",scale:"linear",reversed:false}],rows}));
 const document=normal({...raw,rowIds:["r17","r15","r0","r-missing","r-ne"],columnIds:["time"],presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]},appearance:{...raw.appearance,participation:{0:[0,1,2,3]}}});
 const body={id:pin.id,kind:"matrix",document};store.save({id:pin.id,baseVersion:0,operationId:"seed-source-m",body});
 const data=fixedMatrixSource(readMatrixFile(document),pin),hashes=new Map(data.roster.map(r=>{const k=benchmarkParticipantKey(r.participant);return [k,hash(k)] as const;}));
 const selection={anchorRowId:"r17",slot:0 as const,columnId:"time",picks:[{participantId:a.id,sourceRowId:"r15",runId:"r15"}]},title="固定侧原稿",seed=hash(fixedCopyIntent(data,selection,title).input),tokens=fixedCopyTokens(seed),draft=projectFixedCopy(data,selection,title,seed,hashes);
 store.save({id:tokens.id,baseVersion:0,operationId:tokens.operationId,body:{id:tokens.id,kind:"matrix",document:normal(draft)}},undefined,undefined,library);
 const changed={...draft,spec:{...draft.spec,title:"固定侧编辑稿",rows:draft.spec.rows.map((r,i)=>i===1?{...r,values:[1.25]}:r)}};
 store.save({id:tokens.id,baseVersion:1,operationId:"edit-fixed-v2",body:{id:tokens.id,kind:"matrix",document:normal(changed)}},undefined,undefined,library);
 store.save({id:pin.id,baseVersion:1,operationId:"source-m-v2",body:{...body,document:normal({...readMatrixFile(document),spec:{...readMatrixFile(document).spec,title:"原来源已升版"}})}});
 return {id:tokens.id,source:pin.id,expected:[15,1.25,null,9]};
}
function seedGain(store:WorkStore,library:string){
 const pin={library,id:"source-ranking",kind:"ranking" as const,version:1};
 const assay={benchmark:"合成基准",version:"v1",split:"测试",taskSet:"同组题",samples:"pool-40",sampleCount:40,metric:"正确率",unit:"%",better:"higher",aggregation:"逐题平均",protocol:"合成协议v1",quantity:"score"};
 const models=[fixture.entrants.A,fixture.entrants.HA].map((p,i)=>{const participant=readBenchmarkParticipant(p),score=i?17:0;return {rowId:"rank-"+i,name:"同名",provider:"合成",score,cost:null,publicApi:null,participant,originalMeasurement:{score,cost:null,source:"作者登记",sourceUrl:"#",participant,evaluation:{dataset:assay.benchmark,datasetVersion:assay.version,task:assay.taskSet,date:"2026-01-01",sampleRef:assay.samples,sampleCount:40,modelVersion:"1"}}};});
 const dataset=readDataset(JSON.stringify({title:"原榜",metric:"正确率",source:"合成",sourceUrl:"#",models}));const body={id:pin.id,updatedAt:"2026-01-01T00:00:00Z",dataset,customColors:{}};store.save({id:pin.id,baseVersion:0,operationId:"seed-source-r",body:JSON.parse(JSON.stringify(body))});
 const data=gainWorkSource(pin,store.get(pin.id)!.body),hashes=new Map(data.source.roster.map(r=>{const k=benchmarkParticipantKey(r.participant);return [k,hash(k)] as const;}));
 const [a,b]=gainOptionsByHashes(data,hashes).map(o=>readGainClaim({level:"author",record:{...o.record,value:o.value},assay,scope:"result",measurementRef:"合成记录 "+o.record.run}));const sheet={title:"作者声明",baseline:a,combination:b},seed=hash(gainWorkIntent(data,sheet,hashes).input),tokens=gainWorkTokens(seed),draft=projectGainWork(data,sheet,seed,hashes);
 store.save({id:tokens.id,baseVersion:0,operationId:tokens.operationId,body:{id:tokens.id,kind:"matrix",document:normal(draft)}},undefined,undefined,library);
 const changed={...draft,spec:{...draft.spec,title:"增益编辑稿",rows:draft.spec.rows.map((r,i)=>i?{...r,values:[18]}:r)}};
 store.save({id:tokens.id,baseVersion:1,operationId:"edit-gain-v2",body:{id:tokens.id,kind:"matrix",document:normal(changed)}},undefined,undefined,library);
 return {id:tokens.id,source:pin.id,expected:[0,18]};
}
test("explicit private handoff from exact A histories into independent B, cold-edit and all ordinary gates remain closed",async t=>{
 const ad=mkdtempSync(join(tmpdir(),"handoff-A-")),bd=mkdtempSync(join(tmpdir(),"handoff-B-"));const A=new WorkStore(ad);let B=new WorkStore(bd);const al=libraryIdentity(A).id,bl=libraryIdentity(B).id;
 t.after(()=>{A.close();B.close();rmSync(ad,{recursive:true,force:true});rmSync(bd,{recursive:true,force:true});});
 const works=[seedFixed(A,al),seedGain(A,al)];const before=JSON.stringify(A.list());const apiA=createApi({version:"test",buildId:"handoff-A"},A);let apiB=createApi({version:"test",buildId:"handoff-B"},B);
 const req=(api:typeof apiA,library:string|undefined,path:string,body?:unknown,method?:string)=>api.request("http://127.0.0.1"+path,{method:method??(body===undefined?"GET":"POST"),headers:{"X-WildBench-Sample":"1","Content-Type":"application/json",...(library?{"X-WildBench-Library":library}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 for(const [i,w] of works.entries()){
   const p=itemsRoute+"/"+w.id,preview=await req(apiA,al,p+"/private-handoff-preview",{head:2,version:2});assert.equal(preview.status,200);const shown=await preview.json();assert.equal(shown.source.id,w.source);assert.equal(shown.source.version,1);assert.equal(shown.archive,undefined);assert.match(shown.privateScope,/私有/);
   assert.equal((await req(apiA,al,p+"/private-handoff-export",{head:2,version:2,archiveSha256:shown.archiveSha256,confirmPrivate:false})).status,422);
   const exported=await req(apiA,al,p+"/private-handoff-export",{head:2,version:2,archiveSha256:shown.archiveSha256,confirmPrivate:true});assert.equal(exported.status,200);const {archive}=await exported.json();const pack=readPrivateDerivedHandoffSync(archive,hash);assert.equal(pack.file.created.version,1);assert.equal(pack.file.current.version,2);assert.equal(pack.file.sourceRevision.version,1);
   const input={archive,archiveSha256:shown.archiveSha256,nonce:String(i+1).repeat(32),confirmPrivate:true};const intent=preparePrivateHandoffCreate(input,bl);const dst=itemsRoute+"/"+intent.id;assert.notEqual(intent.id,w.id);
   assert.equal((await req(apiB,bl,itemsRoute+"/private-handoff/import",{...input,confirmPrivate:false})).status,422);
   assert.equal((await req(apiB,bl,dst,{body:intent.body,baseVersion:0,operationId:intent.operationId},"PUT")).status,422);assert.equal(B.get(intent.id),null);
   const received=await req(apiB,bl,itemsRoute+"/private-handoff/import",input);assert.equal(received.status,200,await received.clone().text());const published=await received.json();assert.equal(published.snapshot.id,intent.id);assert.equal(published.snapshot.version,1);assert.equal(published.replayed,false);
   const duplicate=await req(apiB,bl,itemsRoute+"/private-handoff/import",input);assert.equal(duplicate.status,200);assert.equal((await duplicate.json()).replayed,true);assert.equal(B.history(intent.id).length,1);
   assert.equal((await req(apiB,undefined,dst)).status,403);assert.equal((await req(apiB,al,dst)).status,409);assert.equal((await req(apiB,undefined,itemsRoute)).status,200);
   const hidden=await (await req(apiB,undefined,itemsRoute)).json();assert.ok(!hidden.items.some((row:{id:string})=>row.id===intent.id));
   const draft=readMatrixFile(published.snapshot.body.document);assert.deepEqual(draft.spec.rows.map(r=>r.values[0]),w.expected);assert.equal(draft.privateHandoff?.archive,archive);assert.ok(draft.fixedSideOrigin||draft.gainOrigin);assert.equal(B.get(w.source),null);assert.throws(()=>readPortable(JSON.stringify(published.snapshot)));
   const revised={...draft,spec:{...draft.spec,title:"新库内继续编辑"}};const saved=await req(apiB,bl,dst,{baseVersion:1,operationId:"edit-handoff-"+i,body:{id:intent.id,kind:"matrix",document:normal(revised)}},"PUT");assert.equal(saved.status,200,await saved.clone().text());
   const changedArchive={...revised,privateHandoff:{...draft.privateHandoff!,archive:archive+" "}};assert.equal((await req(apiB,bl,dst,{baseVersion:2,operationId:"bad-handoff-"+i,body:{id:intent.id,kind:"matrix",document:normal(changedArchive)}},"PUT")).status,422);assert.equal(B.get(intent.id)!.version,2);
   if(draft.gainOrigin){const hashes=new Map(draft.spec.rows.map(r=>{const k=benchmarkParticipantKey(r.participant!);return [k,hash(k)] as const;}));assert.equal(currentGainWork(revised,hashes)?.result.kind,"blocked");}
   B.close();B=new WorkStore(bd);apiB=createApi({version:"test",buildId:"cold-B"},B);const cold=await req(apiB,bl,dst);assert.equal(cold.status,200);const item=await cold.json();assert.equal(item.version,2);assert.equal(readMatrixFile(item.body.document).privateHandoff?.archive,archive);assert.equal(readMatrixFile(item.body.document).spec.title,"新库内继续编辑");
   const directory=(await (await req(apiB,bl,itemsRoute)).json()).items as Parameters<typeof galleryCombinationWorks>[0];
   const target=galleryCombinationWorks(directory).find(row=>row.id===intent.id);assert.ok(target);
   const transport={library:()=>bl,exact:async()=>({items:[...directory],rankings:[],batches:[],current:item}) as Awaited<ReturnType<typeof workClient.directory>>};
   assert.deepEqual(await verifyGalleryCombination(bl,target,()=>true,transport),{id:intent.id,library:bl,version:2});
   await assert.rejects(verifyGalleryCombination(bl,target,()=>false,transport));
   const disallowed=await req(apiB,bl,dst+"/publications",{baseVersion:2});assert.notEqual(disallowed.status,200);
 }
 assert.equal(JSON.stringify(A.list()),before);
});
