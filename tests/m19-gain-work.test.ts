import {test} from "node:test";
import {galleryCombinationWorks, verifyGalleryCombination} from "../src/app/builder/chart-library/gallery-combination-open";
import {joinedDirectory} from "../src/app/builder/joined-item";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {createApi} from "../src/backend/api";
import {WorkStore} from "../src/backend/work-library/store";
import {libraryIdentity} from "../src/backend/work-library/identity";
import {bindLibrary} from "../src/app/builder/work-session-headers";
import {fixedCreateBrowserIO,FixedCreateUnconfirmed,type FixedCreateIO} from "../src/app/builder/studio/create-fixed-side-matrix";
import {prepareGainMatrixCreate} from "../src/app/builder/studio/create-gain-matrix";
import {FrozenGainPaper} from "../src/app/builder/studio/gain-work-controls";
import {workClient} from "../src/app/builder/studio/work-client";
import {benchmarkParticipantKey,readBenchmarkParticipant} from "../src/shared/benchmark-participant";
import {readGainClaim,type GainOption} from "../src/shared/participant-gain";
import {currentGainWork} from "../src/shared/participant-gain-work";
import {fixedMatrixSource} from "../src/shared/participant-fixed-source";
import {gainWorkSource} from "../src/shared/participant-gain-work-source";
import {gainOptions} from "../src/shared/participant-gain-source";
import {readMatrixFile,serializeMatrixFile} from "../src/shared/matrix-document";
import {readDataset} from "../src/shared/ranking";
import {defaultMatrixPresentation} from "../src/shared/matrix-presentation";
import {apiPrefix} from "../src/shared/import-api";
import {itemsRoute,normalizeDocument,readPortable} from "../src/shared/work-items";
import {fixture} from "./m19-combination-gain-fixture";
const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
const participants=[fixture.entrants.A,fixture.entrants.HA].map(p=>readBenchmarkParticipant(p));
const assay={benchmark:"合成样例基准",version:"v1",split:"冻结A",taskSet:"同一批题",samples:"pool-40",sampleCount:40,metric:"正确率",unit:"%",better:"higher",aggregation:"不加权逐题平均",protocol:"合成协议v1",quantity:"score"};
const claim=(o:GainOption)=>readGainClaim({level:"author",record:{...o.record,value:o.value},assay,measurementRef:"仅合成测量记录："+o.record.run,scope:"result"});
const checkIds=(op:string)=>/^gain-[0-9a-f]{64}$/.test(op);
function createIO(mem:Map<string,string>):FixedCreateIO{return {...fixedCreateBrowserIO,lock:async(_k,f)=>f(),pending:k=>mem.get(k)??null,mark:(k,v)=>{mem.set(k,v);},clear:(k,v)=>{if(mem.get(k)===v)mem.delete(k);}};}
test("a joined ranking creates only a two-reading gain work: once-only receipt, editable copy v2 withdraws delta, cold SQLite retains original values and source identities",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"m19-gain-rank-"));let store=new WorkStore(dir),api=createApi({version:"test",buildId:"m19-gain"},store);
  const lib=libraryIdentity(store).id,id="rank-origin",src=readDataset(JSON.stringify({title:"原始合成榜",metric:"正确率",source:"合成记录",sourceUrl:"#",
    models:participants.map((p,i)=>({rowId:"original-rank-"+i,name:"同名",provider:"合成",score:i?17:0,cost:null,publicApi:null,participant:p,
      originalMeasurement:{score:i?17:0,cost:null,source:"合成原始记录",sourceUrl:"#",participant:p,evaluation:{dataset:assay.benchmark,datasetVersion:assay.version,task:assay.taskSet,date:"2026-01-01",sampleRef:assay.samples,sampleCount:assay.sampleCount,modelVersion:"1"}}}))}));
  const body=JSON.parse(JSON.stringify({id,updatedAt:"2026-01-01T00:00:00.000Z",dataset:src,customColors:{}}));
  store.save({id,baseVersion:0,operationId:"seed-original-ranking",body});
  const orig=store.get(id)!.body,originalJSON=JSON.stringify(orig);
  const oldFetch=globalThis.fetch,events:{p:string;m:string;s:number}[]=[],mem=new Map<string,string>(),io=createIO(mem);
  t.after(()=>{bindLibrary();globalThis.fetch=oldFetch;store.close();rmSync(dir,{recursive:true,force:true});});
  bindLibrary(lib);let lose=false,loseReceipt=false,advance=false;
  globalThis.fetch=async(raw,init)=>{const u=new URL(String(raw),"http://127.0.0.1");assert.ok(u.pathname.startsWith(apiPrefix));u.pathname=u.pathname.slice(apiPrefix.length);
    const p=u.pathname,m=init?.method??"GET";assert.equal(new Headers(init?.headers).get("X-WildBench-Library"),lib);
    if(advance&&m==="PUT"){advance=false;store.save({id,baseVersion:1,operationId:"peer-new-revision",body:{...body,dataset:{...src,title:"同一来源v2"}}});}
    const response=await api.request(u,init);events.push({p,m,s:response.status});
    if(lose&&m==="PUT"){lose=false;assert.equal(response.status,200);throw new Error("synthetic post-commit receipt loss");}
    if(loseReceipt&&p.endsWith("/receipt")){loseReceipt=false;throw new Error("synthetic first read unavailable");}return response;};
  const input=gainWorkSource({kind:"ranking",id,version:1,library:lib},orig),target={input,current:()=>true},opts=await gainOptions(input,async s=>digest(s)),
    sheet={title:"合成可编辑增益",baseline:claim(opts[0]),combination:claim(opts[1])};
  await assert.rejects(prepareGainMatrixCreate(target,{...sheet,combination:{...sheet.combination,assay:{...sheet.combination.assay,sampleCount:400}}},()=>true,io));assert.equal(events.length,0);
  let open=true;const cancelled=await prepareGainMatrixCreate(target,sheet,()=>open,io);open=false;await assert.rejects(cancelled.commit());assert.equal(events.length,0);
  const op=await prepareGainMatrixCreate(target,sheet,()=>true,io);assert.ok(checkIds(op.id));lose=true;loseReceipt=true;await assert.rejects(op.commit(),FixedCreateUnconfirmed);
  assert.equal(mem.size,1);assert.equal(events.filter(e=>e.m==="PUT"&&e.p===itemsRoute+"/"+op.id&&e.s===200).length,1);
  const at=events.length;assert.deepEqual(await op.verify(),{id:op.id,version:1});assert.ok(events.slice(at).every(e=>e.m==="GET"));assert.equal(mem.size,0);
  const duplicate=await prepareGainMatrixCreate(target,sheet,()=>true,io);assert.deepEqual(await duplicate.commit(),{id:op.id,version:1});assert.equal(events.filter(e=>e.m==="PUT").length,1);
  const head=await workClient.read(op.id),wire=head.body.document,draft=readMatrixFile(wire),origin=draft.gainOrigin!;
  const galleryRows=galleryCombinationWorks(await joinedDirectory()),gallery=galleryRows.find(r=>r.id===op.id)!;
  assert.ok(gallery);assert.deepEqual(await verifyGalleryCombination(lib,gallery,()=>true),{id:op.id,library:lib,version:1});
  await assert.rejects(verifyGalleryCombination(lib,gallery,()=>false));
  const exact=await workClient.directory(op.id,"studio-exact"),ordinary={...exact,current:{...head,body:{...head.body,document:serializeMatrixFile({...draft,gainOrigin:undefined})}}};
  await assert.rejects(verifyGalleryCombination(lib,gallery,()=>true,{library:()=>lib,exact:async()=>ordinary}));
  assert.equal(JSON.parse(wire).version,6);assert.equal(draft.spec.measures.length,1);assert.equal(draft.spec.measures[0].unit,"%");
  assert.deepEqual(draft.spec.rows.map(r=>r.values),[[0],[17]]);assert.deepEqual(draft.spec.rows.map(r=>r.participant),participants);assert.deepEqual(draft.rowIds,origin.copyRows);
  assert.equal(origin.copyId,op.id);assert.equal(origin.copyColumn,draft.columnIds![0]);assert.deepEqual([origin.baseline,origin.combination],[sheet.baseline,sheet.combination]);
  assert.ok(draft.rowIds!.every(x=>!x.startsWith("original-rank-")));assert.notEqual(origin.copyColumn,"score");assert.doesNotMatch(JSON.stringify(origin),/"endpoint"|"configuration"/);
  assert.throws(()=>readPortable(JSON.stringify(head)));
  const hashes=new Map(participants.map(p=>[benchmarkParticipantKey(p),digest(benchmarkParticipantKey(p))] as const));
  const now=currentGainWork(draft,hashes)!;assert.equal(now.result.kind,"delta");if(now.result.kind!=="delta")throw new Error("expected original observation");
  assert.deepEqual([now.result.delta,now.result.relativePercent,now.result.unit,now.result.level],[17,null,"百分点","author"]);
  const visible=renderToStaticMarkup(createElement(FrozenGainPaper,{draft,hashes,original:true}));
  assert.match(visible,/17/);assert.match(visible,/百分点/);assert.match(visible,/未经独立测量核验/);assert.doesNotMatch(visible,/original-rank-|pool-40|local-A/);
  assert.deepEqual(currentGainWork({...draft,appearance:{...draft.appearance,participation:{0:[0]}}},hashes)!.result,{kind:"blocked",reason:"not-entered"});
  assert.equal(currentGainWork({...draft,spec:{...draft.spec,rows:draft.spec.rows.map((r,i)=>i?r:{...r,hidden:true})}},hashes)!.result.kind,"blocked");
  assert.equal(currentGainWork({...draft,spec:{...draft.spec,measures:draft.spec.measures.map(m=>({...m,unit:"分"}))}},hashes)!.result.kind,"blocked");
  for(const unit of ["分",undefined])assert.deepEqual(currentGainWork({...draft,spec:{...draft.spec,measures:draft.spec.measures.map(m=>({...m,unit}))}},hashes)!.result,{kind:"blocked",reason:"unit"});
  assert.equal(currentGainWork({...draft,spec:{...draft.spec,title:"只改图题"}},hashes)!.result.kind,"delta");
  // All six are legal ordinary changes. Compare canonical cold results, not stale render-time values.
  for(const patch of [{role:"uncertainty" as const},{role:"sample-count" as const},{componentOf:"另一总量"},{comparisonGroup:"另组"},{format:"number" as const},{format:"usd" as const}]){
    const altered=readMatrixFile(serializeMatrixFile({...draft,spec:{...draft.spec,measures:draft.spec.measures.map(m=>({...m,...patch}))}}));
    assert.deepEqual(currentGainWork(altered,hashes)!.result,{kind:"blocked",reason:"measurement-kind"});
    const page=renderToStaticMarkup(createElement(FrozenGainPaper,{draft:altered,hashes,original:true}));assert.match(page,/已撤下原差值/);assert.doesNotMatch(page,/<svg/);
    assert.deepEqual(altered.spec.rows.map(r=>r.values),[[0],[17]]);assert.deepEqual(altered.gainOrigin,origin);
  }
  const explicitScore=readMatrixFile(serializeMatrixFile({...draft,spec:{...draft.spec,measures:draft.spec.measures.map(m=>({...m,role:"score" as const,reversed:true}))}}));
  assert.equal(currentGainWork(explicitScore,hashes)!.result.kind,"delta");
  const forged=serializeMatrixFile({...draft,gainOrigin:{...origin,baseline:{...origin.baseline,measurementRef:"改掉冻结的出处"}}});
  await assert.rejects(workClient.save(head,forged));assert.equal(store.get(op.id)?.version,1);
  const edited={...draft,spec:{...draft.spec,rows:draft.spec.rows.map((r,i)=>i?{...r,values:[18]}:r)}};
  await workClient.save(head,serializeMatrixFile(edited));const saved=await workClient.read(op.id);
  await assert.rejects(verifyGalleryCombination(lib,gallery,()=>true));
  assert.equal(saved.version,2);assert.equal(JSON.stringify(store.get(id)?.body),originalJSON);
  store.close();store=new WorkStore(dir);api=createApi({version:"test",buildId:"m19-cold"},store);
  const cold=(await workClient.directory(op.id,"studio-exact")).current!;assert.equal(cold.id,op.id);assert.equal(cold.version,2);assert.equal(cold.body.document,saved.body.document);
  const again=readMatrixFile(cold.body.document);assert.deepEqual(again.spec.rows.map(r=>r.values),[[0],[18]]);assert.deepEqual(again.gainOrigin,origin);
  assert.deepEqual(currentGainWork(again,hashes)!.result,{kind:"blocked",reason:"edited"});
  const afterHtml=renderToStaticMarkup(createElement(FrozenGainPaper,{draft:again,hashes,original:true}));assert.match(afterHtml,/role="status"/);assert.doesNotMatch(afterHtml,/<svg|17 个百分点|18 个百分点/);assert.equal(store.history(op.id).find(h=>h.version===1)?.body.document,wire);
  assert.equal(JSON.stringify(store.get(id)?.body),originalJSON);
  const raced=await prepareGainMatrixCreate(target,{...sheet,title:"提交前来源正好升版"},()=>true,io);advance=true;await assert.rejects(raced.commit());assert.equal(store.get(raced.id),null);assert.equal(store.get(id)?.version,2);
  assert.equal(JSON.stringify(store.history(id).find(h=>h.version===1)?.body),originalJSON);
});
test("matrix source keeps true zero and one original measure; missing or excluded cells cannot create, joined synthetic scope and cold local file are distinct",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"m19-gain-matrix-")),s=new WorkStore(dir),api=createApi({version:"test",buildId:"m19-gain-mx"},s);
  const lib=libraryIdentity(s).id,id="matrix-source";const m=readMatrixFile(JSON.stringify({kind:"matrix",title:"原始合成矩阵",description:"只含合成数据",source:"合成",referenceUrl:"#",
    measures:[{label:"正确率",unit:"%",format:"percent",better:"higher",scale:"linear",reversed:false}],rows:participants.map((p,i)=>({name:"同名",provider:"合成",group:"实验",participant:p,values:[i?17:0]}))}));
  const draft={...m,presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]},rowIds:["a-run","ha-run"],columnIds:["p"]};
  // R1 deliberately forbids attributing a legacy per-cell citation to a typed entrant. Do not weaken this gate to construct a fixture.
  const legacyCitation={rowId:"ha-run",columnId:"p",dataset:assay.benchmark,datasetVersion:assay.version,sourceUrl:"https://bench.example.org/registered",handEdited:false};
  assert.throws(()=>normalizeDocument("matrix",serializeMatrixFile({...draft,publicMeasurements:[legacyCitation]})),/没有参评配置签名/);
  const document=normalizeDocument("matrix",serializeMatrixFile(draft)),body={kind:"matrix" as const,id,document};
  s.save({id,baseVersion:0,operationId:"seed-matrix",body});const f=globalThis.fetch;t.after(()=>{bindLibrary();globalThis.fetch=f;s.close();rmSync(dir,{recursive:true,force:true});});
  bindLibrary(lib);const events:string[]=[];globalThis.fetch=(raw,init)=>{const u=new URL(String(raw),"http://127.0.0.1");u.pathname=u.pathname.slice(apiPrefix.length);events.push(init?.method??"GET");return Promise.resolve(api.request(u,init));};
  const pin={kind:"matrix" as const,id,version:1,library:lib},input=gainWorkSource(pin,body),[a,b]=await gainOptions(input,async s=>digest(s)),sheet={title:"由原矩阵另建",baseline:claim(a),combination:claim(b)},io=createIO(new Map());
  const wrong={...sheet,baseline:{...sheet.baseline,assay:{...sheet.baseline.assay,benchmark:"不同基准"}}};
  await assert.rejects(prepareGainMatrixCreate({input,current:()=>true},wrong,()=>true,io));assert.equal(events.length,0);
  for(const changed of [{...draft,appearance:{...draft.appearance,participation:{0:[0]}}},{...draft,spec:{...draft.spec,rows:draft.spec.rows.map((r,i)=>i?{...r,values:[null]}:r)}}]){
    const excluded=gainWorkSource(pin,{...body,document:serializeMatrixFile(changed)});
    await assert.rejects(prepareGainMatrixCreate({input:excluded,current:()=>true},sheet,()=>true,io));assert.equal(events.length,0);
  }
  const op=await prepareGainMatrixCreate({input,current:()=>true},sheet,()=>true,io);await op.commit();assert.equal(events.filter(m=>m==="PUT").length,1);
  const get=(path:string,owner?:string)=>api.request("http://127.0.0.1"+path,{headers:{"X-WildBench-Sample":"1",...(owner?{"X-WildBench-Library":owner}:{})}});
  // Only the denial envelope/status is inspected for invalid bindings; no non-synthetic payload is used.
  for(const path of [itemsRoute+"/"+op.id,itemsRoute+"/"+op.id+"/history",itemsRoute+"/"+op.id+"/metadata"]){const n=await get(path);assert.equal(n.status,403);assert.deepEqual(Object.keys(await n.json()),["error"]);
    const w=await get(path,"another-synthetic-owner");assert.equal(w.status,409);assert.deepEqual(Object.keys(await w.json()),["error"]);assert.equal((await get(path,lib)).status,200);}
  const got=readMatrixFile((await workClient.read(op.id)).body.document);assert.equal(got.gainOrigin!.baseline.record.row,"a-run");assert.equal(got.gainOrigin!.combination.record.column,"p");
  assert.deepEqual(got.spec.rows.map(x=>x.values),[[0],[17]]);assert.deepEqual(readMatrixFile(serializeMatrixFile(got)).gainOrigin,got.gainOrigin);
  assert.throws(()=>fixedMatrixSource(got,{...pin,id:op.id}));
  assert.throws(()=>gainWorkSource({...pin,id:op.id},{...body,id:op.id,document:serializeMatrixFile(got)}));assert.equal(s.get(id)?.version,1);assert.equal(s.get(id)?.body.document,document);
});
