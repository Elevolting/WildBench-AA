import {test} from "node:test";
import {galleryCombinationWorks, verifyGalleryCombination} from "../src/app/builder/chart-library/gallery-combination-open";
import {joinedDirectory} from "../src/app/builder/joined-item";
import {createHash} from "node:crypto";
import {projectFixedCopy} from "../src/shared/participant-fixed-copy";
import {benchmarkParticipantKey} from "../src/shared/benchmark-participant";
import {matrixPublication} from "../src/shared/matrix-scoring";
import {nativeValue} from "../src/app/builder/studio/_matrix/matrix-comparison";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {useMatrixVisuals} from "../src/app/builder/studio/_matrix/studio-matrix-visuals";
import {MatrixBenchmarkGroupedView} from "../src/app/builder/studio-matrix-extra-views";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createApi} from "../src/backend/api";
import {WorkStore} from "../src/backend/work-library/store";
import {libraryIdentity} from "../src/backend/work-library/identity";
import {bindLibrary} from "../src/app/builder/work-session-headers";
import {fixedCreateBrowserIO,FixedCreateUnconfirmed,prepareFixedMatrixCreate,type FixedCreateIO} from "../src/app/builder/studio/create-fixed-side-matrix";
import {workClient} from "../src/app/builder/studio/work-client";
import {fixedMatrixSource,fixedRankingSource} from "../src/shared/participant-fixed-source";
import type {BenchmarkParticipant} from "../src/shared/benchmark-participant";
import {readMatrixFile,serializeMatrixFile} from "../src/shared/matrix-document";
import {readDataset} from "../src/shared/ranking";
import {defaultMatrixPresentation} from "../src/shared/matrix-presentation";
import {apiPrefix} from "../src/shared/import-api";
import {itemsRoute,normalizeDocument,readPortable} from "../src/shared/work-items";

const who=(id:string,other:string):BenchmarkParticipant=>({schema:1,id,mode:"router",displayName:"同名",
  members:[{kind:"harness",catalogId:"H",name:"H",role:"route",provider:"合成",version:"1",endpoint:"secret-h",configuration:null,effort:null,serviceTier:null},
    {kind:"model",catalogId:other,name:"模型",role:"generate",provider:"合成",version:"1",endpoint:"secret-"+other,configuration:"private-config",effort:"max",serviceTier:null}]});
const a=who("p-a","A"),b=who("p-b","B"),c=who("p-c","C"),d=who("p-d","D");
const ids=["r-17","r-15","r-zero","r-missing","r-ne","r-hidden"];
function matrix(){
  const original=readMatrixFile(JSON.stringify({kind:"matrix",title:"原矩阵",description:"仅合成",source:"合成",referenceUrl:"#",
    measures:[{label:"耗时",format:"number",better:"lower",scale:"linear",unit:"ms",reversed:true}],
    rows:[a,a,b,c,d,who("p-hidden","X")].map((p,i)=>({name:"同名",provider:"合成厂商",group:"组"+i,values:[[17,15,0,null,9,888][i]],participant:p,...(i===5?{hidden:true}:{})}))}));
  return {...original,presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]},rowIds:ids,columnIds:["time"],appearance:{...original.appearance,participation:{0:[0,1,2,3,5]}}};
}
test("ordinary fixed-side new matrix uses one real metric, one PUT and read-only recovery; current edits, frozen run and original revision survive reopening SQLite",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"m19-fixed-work-"));let store=new WorkStore(dir);
  let api=createApi({version:"test",buildId:"m19-fixed"},store);
  const lib=libraryIdentity(store).id,sourceId="source-matrix",wire=normalizeDocument("matrix",serializeMatrixFile(matrix()));
  const srcBody={id:sourceId,kind:"matrix" as const,document:wire};
  store.save({id:sourceId,baseVersion:0,operationId:"seed-original",body:srcBody});
  const oldFetch=globalThis.fetch,markers=new Map<string,string>(),events:{p:string;m:string;status:number}[]=[];
  t.after(()=>{bindLibrary();globalThis.fetch=oldFetch;store.close();rmSync(dir,{recursive:true,force:true});});
  bindLibrary(lib);
  let losePut=false,loseReceipt=false,advanceBeforePut=false;
  globalThis.fetch=async(input,init)=>{
    const url=new URL(String(input),"http://127.0.0.1");assert.ok(url.pathname.startsWith(apiPrefix));url.pathname=url.pathname.slice(apiPrefix.length);
    const p=url.pathname,m=init?.method??"GET";assert.equal(new Headers(init?.headers).get("X-WildBench-Library"),lib);
    if(advanceBeforePut&&m==="PUT"){advanceBeforePut=false;store.save({id:sourceId,baseVersion:1,operationId:"peer-title",body:{...srcBody,document:wire+" "}});}
    const res=await api.request(url,init);events.push({p,m,status:res.status});
    if(losePut&&m==="PUT"){losePut=false;assert.equal(res.status,200);throw new Error("synthetic lost write acknowledgment after commit");}
    if(loseReceipt&&p.endsWith("/receipt")){loseReceipt=false;throw new Error("synthetic unavailable read");}
    return res;
  };
  const io:FixedCreateIO={...fixedCreateBrowserIO,lock:async(_k,f)=>f(),pending:k=>markers.get(k)??null,mark:(k,v)=>{markers.set(k,v);},clear:(k,v)=>{if(markers.get(k)===v)markers.delete(k);}};
  const source=fixedMatrixSource(readMatrixFile(wire),{kind:"matrix",id:sourceId,library:lib,version:1}), target={source,current:()=>true};
  const choice={anchorRowId:ids[0],slot:0 as const,columnId:"time",picks:[{participantId:a.id,sourceRowId:ids[1],runId:ids[1]}]};
  await assert.rejects(prepareFixedMatrixCreate(target,{...choice,picks:[]},"挑重复记录",()=>true,io),/选择/);
  let active=true;const cancel=await prepareFixedMatrixCreate(target,choice,"取消",()=>active,io);active=false;
  await assert.rejects(cancel.commit());assert.equal(events.length,0);
  const action=await prepareFixedMatrixCreate(target,choice,"合成固定侧",()=>true,io);
  losePut=true;loseReceipt=true;await assert.rejects(action.commit(),FixedCreateUnconfirmed);
  assert.equal(events.filter(e=>e.m==="PUT"&&e.p===itemsRoute+"/"+action.id&&e.status===200).length,1);assert.equal(markers.size,1);
  const boundary=events.length;assert.deepEqual(await action.verify(),{id:action.id,version:1});assert.ok(events.slice(boundary).every(e=>e.m==="GET"));assert.equal(markers.size,0);
  const retry=await prepareFixedMatrixCreate(target,choice,"合成固定侧",()=>true,io);assert.deepEqual(await retry.commit(),{id:action.id,version:1});
  assert.equal(events.filter(e=>e.m==="PUT").length,1);assert.equal(store.history(sourceId).length,1);
  const head=await workClient.read(action.id),doc=head.body.document,f=readMatrixFile(doc),origin=f.fixedSideOrigin!;
  const gallery=galleryCombinationWorks(await joinedDirectory()).find(r=>r.id===action.id)!;
  assert.ok(gallery);assert.deepEqual(await verifyGalleryCombination(lib,gallery,()=>true),{id:action.id,library:lib,version:1});
  await assert.rejects(verifyGalleryCombination(lib,gallery,()=>false));
  assert.equal(JSON.parse(doc).version,5);assert.equal(f.spec.measures.length,1);assert.equal(f.spec.measures[0].unit,"ms");
  assert.deepEqual(f.spec.rows.map(r=>r.values[0]),[15,0,null,9]);assert.deepEqual(f.spec.rows.map(r=>[r.provider,r.group]),[["合成厂商","组1"],["合成厂商","组2"],["合成厂商","组3"],["合成厂商","组4"]]);
  assert.deepEqual(f.appearance.participation[0],[0,1,2]);assert.deepEqual(origin.rows.map(r=>[r.state,r.sourceRow,r.run,r.originalValue]),[["registered","r-15","r-15",15],["registered","r-zero","r-zero",0],["missing","r-missing","r-missing",null],["not-entered","r-ne","r-ne",9]]);
  assert.equal(origin.source.id,sourceId);assert.equal(origin.source.version,1);assert.deepEqual(origin.choice.picks,choice.picks);
  assert.deepEqual(origin.rows.map(r=>r.copyRow),f.rowIds);assert.ok(f.rowIds?.every(k=>!ids.includes(k)));assert.notEqual(f.columnIds?.[0],"time");assert.equal(origin.copyColumn,f.columnIds?.[0]);
  assert.doesNotMatch(JSON.stringify(origin),/secret-|private-config|r-hidden|888/);
  assert.throws(()=>readPortable(JSON.stringify(head)));
  const edit={...f,spec:{...f.spec,rows:f.spec.rows.map((r,i)=>i===1?{...r,values:[2.125]}:r)}};
  await workClient.save(head,serializeMatrixFile(edit));assert.equal(store.get(action.id)?.version,2);
  await assert.rejects(verifyGalleryCombination(lib,gallery,()=>true));
  const changed=await workClient.read(action.id),parsed=readMatrixFile(changed.body.document);
  assert.deepEqual(parsed.spec.rows.map(r=>r.values[0]),[15,2.125,null,9]);assert.deepEqual(parsed.fixedSideOrigin,origin);
  const without={...parsed,fixedSideOrigin:undefined};await assert.rejects(workClient.save(changed,serializeMatrixFile(without)));assert.equal(store.get(action.id)?.version,2);
  const forged={...parsed,fixedSideOrigin:{...origin,rows:origin.rows.map((r,i)=>i===1?{...r,originalValue:2.125}:r)}};
  await assert.rejects(workClient.save(changed,serializeMatrixFile(forged)));assert.equal(store.get(action.id)?.version,2);
  const later=await prepareFixedMatrixCreate(target,choice,"不可跨版创建",()=>true,io);advanceBeforePut=true;await assert.rejects(later.commit());assert.equal(store.get(later.id),null);assert.equal(store.get(sourceId)?.version,2);
  assert.equal(store.history(sourceId).find(s=>s.version===1)?.body.document,wire);
  store.close();store=new WorkStore(dir);api=createApi({version:"test",buildId:"m19-cold"},store);assert.equal(libraryIdentity(store).id,lib);
  const cold=(await workClient.directory(action.id,"studio-exact")).current;assert.equal(cold?.version,2);assert.equal(cold?.body.document,changed.body.document);
  assert.equal(store.history(action.id).find(s=>s.version===1)?.body.document,doc);
  assert.equal((await workClient.read(sourceId)).body.document,wire+" ");
});
test("saved ranking -> independent single-axis matrix keeps the author's original suffix as display only; no synthetic assay or second metric",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"m19-fixed-rank-")),s=new WorkStore(dir),api=createApi({version:"test",buildId:"m19-rank"},s),lib=libraryIdentity(s).id;
  const ds=readDataset(JSON.stringify({title:"单榜源",metric:"耗时",source:"合成",sourceUrl:"#",studioPreview:{view:"index",scoreSuffix:" ms"},
    models:[a,b].map((p,i)=>({rowId:"rank-"+i,name:"同名",provider:"合成厂商",score:[0,2][i],cost:null,publicApi:null,participant:p}))}));
  const id="rank-synthetic",when="2026-01-01T00:00:00.000Z";s.save({id,baseVersion:0,operationId:"seed-ranking",body:JSON.parse(JSON.stringify({id,updatedAt:when,dataset:ds,customColors:{}}))});
  const fetch0=globalThis.fetch;t.after(()=>{bindLibrary();globalThis.fetch=fetch0;s.close();rmSync(dir,{recursive:true,force:true});});
  bindLibrary(lib);globalThis.fetch=(input,init)=>{const u=new URL(String(input),"http://127.0.0.1");u.pathname=u.pathname.slice(apiPrefix.length);return Promise.resolve(api.request(u,init));};
  const mem=new Map<string,string>(),io:FixedCreateIO={...fixedCreateBrowserIO,lock:async(_k,f)=>f(),pending:k=>mem.get(k)??null,mark:(k,v)=>{mem.set(k,v);},clear:k=>{mem.delete(k);}};
  const source=fixedRankingSource(ds,{kind:"ranking",id,version:1,library:lib}),choice={anchorRowId:"rank-0",slot:0 as const,columnId:"score",picks:[]};
  const op=await prepareFixedMatrixCreate({source,current:()=>true},choice,"由榜单另存",()=>true,io);await op.commit();
  // Limit assertions to a fresh synthetic library after its binding guard is installed; never read an unexpected accepted body.
  const get=(path:string,owner?:string)=>api.request("http://127.0.0.1"+path,{headers:{"X-WildBench-Sample":"1",...(owner?{"X-WildBench-Library":owner}:{})}});
  for(const path of [itemsRoute+"/"+op.id,itemsRoute+"/"+op.id+"/history",itemsRoute+"/"+op.id+"/metadata"]){
    const none=await get(path);assert.equal(none.status,403);assert.deepEqual(Object.keys(await none.json()),["error"]);
    const other=await get(path,"another-synthetic-library");assert.equal(other.status,409);assert.deepEqual(Object.keys(await other.json()),["error"]);
    assert.equal((await get(path,lib)).status,200);
  }
  const list=await get(itemsRoute);assert.equal(list.status,200);assert.deepEqual((await list.json()).items,[]);
  assert.ok((await (await get(itemsRoute,lib)).json()).items.some((r:{id:string})=>r.id===op.id));
  const saved=readMatrixFile((await workClient.read(op.id)).body.document);
  assert.deepEqual(saved.spec.rows.map(r=>r.values),[[0],[2]]);assert.equal(saved.spec.measures.length,1);assert.equal(saved.spec.measures[0].unit,undefined);assert.equal(saved.fixedSideOrigin?.basis.displaySuffix," ms");assert.equal(saved.fixedSideOrigin?.source.kind,"ranking");assert.equal(s.get(id)?.version,1);
});

// A saved fixed-side table retains the frozen not-entered original in JSON, but
// no actual plot or weighted score may count that cell as an enrolled measurement.
test("fixed-side plot preserves zero and masks explicitly unenrolled stored raw values", async () => {
  const src=fixedMatrixSource(matrix(),{kind:"matrix",library:"synthetic-m19",id:"source-matrix",version:1});
  const hashes=new Map(src.roster.map(r=>{const key=benchmarkParticipantKey(r.participant);return [key,createHash("sha256").update(key).digest("hex")]}));
  const copy=projectFixedCopy(src,{anchorRowId:ids[0],slot:0,columnId:"time",picks:[{participantId:a.id,sourceRowId:ids[1],runId:ids[1]}]},"合成原值图","a".repeat(64),hashes);
  const before=serializeMatrixFile(copy);
  const view=matrixPublication(copy,defaultMatrixPresentation("bench-group"));
  assert.deepEqual(view.previewSpec.rows.map(r=>r.values[0]),[15,0,null,null]);
  assert.deepEqual(view.rankedRows.map(r=>r.row.values[0]),[0,15]);
  assert.equal(nativeValue(0,view.previewSpec.measures[0]),"0 ms");
  const presentation=defaultMatrixPresentation("bench-group");
  function Plot(){const v=useMatrixVisuals(copy,presentation,{});return createElement(MatrixBenchmarkGroupedView,{...v.comparisonProps,options:presentation,onOptionsChange:()=>{}});}
  const markup=renderToStaticMarkup(createElement(Plot));
  assert.match(markup,/按基准并列/);assert.match(markup,/15 ms/);assert.match(markup,/0 ms/);
  assert.doesNotMatch(markup,/9 ms|secret-|private-config/);assert.match(markup,/模型 · generate · 版本 1 · 档位 max/);
  assert.equal(readMatrixFile(before).spec.rows[3].values[0],9);
  assert.equal(serializeMatrixFile(copy),before);
});

test("ordinary typed matrix grouped chart exposes stable safe labels and excludes explicit unenrollment from raw and normalized marks",()=>{
  const src=matrix(),source=readMatrixFile(serializeMatrixFile({...src,spec:{...src.spec,rows:src.spec.rows.map((r,i)=>({...r,participant:r.participant?{...r.participant,id:r.participant.id+"-"+i,members:r.participant.members.map(m=>m.kind==="model"?{...m,effort:i===1?"low":i===2?"high":"max"}:m)}:undefined}))}}));
  const before=serializeMatrixFile(source),presentation={...defaultMatrixPresentation("bench-group"),benchmarkScale:"raw" as const};
  function Plot(){const v=useMatrixVisuals(source,presentation,{});return createElement(MatrixBenchmarkGroupedView,{...v.comparisonProps,rowLabels:v.previewLabels,participation:v.visibleParticipation,options:presentation,onOptionsChange:()=>{}});}
  const html=renderToStaticMarkup(createElement(Plot));
  assert.match(html,/档位 low/);assert.match(html,/档位 high/);assert.match(html,/档位 max/);
  assert.match(html,/15 ms/);assert.match(html,/0 ms/);assert.doesNotMatch(html,/9 ms|888 ms|secret-|private-config/);
  assert.equal(readMatrixFile(before).spec.rows[4].values[0],9);assert.equal(serializeMatrixFile(source),before);
  const mixed={...source,columnIds:["time","quality"],weights:[50,50],spec:{...source.spec,measures:[...source.spec.measures,{label:"质量",unit:"分",format:"number" as const,better:"higher" as const,scale:"linear" as const,reversed:false}],rows:source.spec.rows.map((row,i)=>({...row,values:[i===4?99:row.values[0],i]}))}};
  const normal={...defaultMatrixPresentation("bench-group"),benchmarkScale:"normalized" as const};
  function Normal(){const v=useMatrixVisuals(mixed,normal,{});return createElement(MatrixBenchmarkGroupedView,{...v.comparisonProps,rowLabels:v.previewLabels,participation:v.visibleParticipation,options:normal,onOptionsChange:()=>{}});}
  const scaled=renderToStaticMarkup(createElement(Normal));assert.doesNotMatch(scaled,/99 ms/);assert.match(scaled,/17 ms（归一化 0）/);assert.match(scaled,/0 ms（归一化 100）/);assert.equal(mixed.spec.rows[4].values[0],99);
});
