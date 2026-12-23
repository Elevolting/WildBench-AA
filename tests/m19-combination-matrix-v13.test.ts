import {after,test} from "node:test";
import {combinationPublicationClient,combinationPublicBody} from "../src/app/builder/studio/combination-publication-client";
import {bindLibrary} from "../src/app/builder/work-session-headers";
import {apiPrefix} from "../src/shared/import-api";
import type {WorkSummary} from "../src/shared/work-library";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {createApi} from "../src/backend/api";
import {WorkStore,restore,type DatabaseSync,type Snapshot} from "../src/backend/work-library/store";
import {libraryIdentity} from "../src/backend/work-library/identity";
import {checkedCombinationMatrixRecord} from "../src/backend/work-library/combination-publication-record";
import {readDataset} from "../src/shared/ranking";
import {readMatrixFile,serializeMatrixFile} from "../src/shared/matrix-document";
import {defaultMatrixPresentation} from "../src/shared/matrix-presentation";
import {combinationMatrixPublicationRoute as matrixRoute,combinationRankingPublicationRoute as rankRoute} from "../src/shared/combination-publication-route";
import {combinationMatrixBody,decodeCombinationMatrix} from "../src/shared/participant-matrix-publication";
const sqlite=process.getBuiltinModule("node:sqlite") as {DatabaseSync:new(path:string,opts?:{readOnly:boolean})=>DatabaseSync};
const sha=(s:string)=>createHash("sha256").update(s,"utf8").digest("hex");
// Windows requires all test-local SQLite handles to close before directory removal.
const suiteRoot=mkdtempSync(join(tmpdir(),"m19-v13-matrix-"));
after(()=>rmSync(suiteRoot,{recursive:true,force:true}));
function root(){return mkdtempSync(join(suiteRoot,"case-"));}
function opened(path:string){
  const s=new WorkStore(path),lib=libraryIdentity(s).id,api=createApi({version:"synthetic",buildId:"matrix-13"},s);
  const hit=(route:string,body?:unknown,library:string|null=lib)=>api.request("http://localhost"+route,{method:body===undefined?"GET":"POST",
    headers:{"X-WildBench-Sample":"1","content-type":"application/json",...(library===null?{}:{"X-WildBench-Library":library})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})});return {s,lib,hit};
}
const member={kind:"model",catalogId:"private-card",provider:"合成",name:"本地合成成员",role:"生成",version:"1",effort:"high",serviceTier:null,endpoint:"private-endpoint",configuration:"private-configuration"};
const participant={schema:1,id:"private-entrant",displayName:"同名",mode:"sequence",members:[{...member,kind:"harness",catalogId:"private-h",name:"合成工具",role:"执行"},member]};
function matrix(id:string,typed:boolean,score=0){
  const d=readMatrixFile(JSON.stringify({kind:"matrix",title:"合成原格发布",description:"仅测试",source:"原始合成标",referenceUrl:"#",
    measures:[{label:"质量",unit:"分",format:"number",better:"higher",scale:"linear",reversed:false},{label:"延时",unit:"ms",format:"number",better:"lower",scale:"linear",reversed:false}],
    rows:[{name:"同名",group:"合成",provider:"作者",values:[score,9],...(typed?{participant}:{})},{name:"同名",group:"合成",provider:"作者",values:[null,2]}]}));
  return {id,kind:"matrix",document:serializeMatrixFile({...d,presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]},
    rowIds:["private-one","private-two"],columnIds:["private-c1","private-c2"],sortByWeighted:false,
    appearance:{...d.appearance,participation:{1:[1]}},...(typed?{publicMeasurements:[{rowId:"private-two",columnId:"private-c2",dataset:"公开合成",datasetVersion:"2",sourceUrl:"https://bench.example.org/document",handEdited:true}]}:{})})};
}
const rank=(id:string)=>({id,updatedAt:"2026-01-01T00:00:00.000Z",customColors:{},dataset:readDataset(JSON.stringify({
  title:"另一项合成单榜",metric:"原始分",source:"本地合成",sourceUrl:"#",models:[{rowId:"rank-row",name:"参评",provider:"合成",score:0,cost:null,publicApi:null,participant}]}))});
const add=(s:WorkStore,id:string,v:number,body:object)=>s.save({id,baseVersion:v,operationId:id+"-save-"+v,body:JSON.parse(JSON.stringify(body))});
const decision=(lib:string,id:string,version:number,schema:number,digest:string,citations:boolean)=>({library:lib,workId:id,baseVersion:version,expectedSchema:schema,expectedDigest:digest,includePublicSources:citations,confirmLocal:true as const,confirmUpgrade:schema<13});
const readDb=(dir:string)=>new sqlite.DatabaseSync(join(dir,"workspace.sqlite"),{readOnly:true});
const ddl=(db:DatabaseSync)=>JSON.stringify(db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY name").all());
test("existing v13 freezes only the chosen ordinary matrix version and source policy; no DDL or changes to earlier ranking and matrix editions",async t=>{
  const parent=root(),dir=join(parent,"original");let app=opened(dir);t.after(()=>app.s.close());const {s,lib,hit}=app,id="raw-matrix",rid="typed-rank",path=matrixRoute+"/"+id;
  add(s,id,0,matrix(id,false));const legacy=s.publishMatrix(id,1);assert.ok(legacy);add(s,id,1,matrix(id,true));
  add(s,rid,0,rank(rid));const rankPreview=s.previewCombinationRankingPublication(rid,1,false)!;
  const oldRank=s.publishCombinationRanking(rid,decision(lib,rid,1,rankPreview.schema,rankPreview.digest,false));assert.ok(oldRank);
  const db=readDb(dir);t.after(()=>db.close());const oldDDL=ddl(db),originals=JSON.stringify(db.prepare("SELECT * FROM revisions ORDER BY id,version").all());
  const archived=JSON.stringify(db.prepare("SELECT * FROM work_publications ORDER BY id,version").all()),rankConsent=JSON.stringify(db.prepare("SELECT * FROM combination_publication_consents WHERE id=?").get(rid));
  assert.equal((await hit(path,undefined,null)).status,403);assert.equal((await hit(path,undefined,"other-synthetic")).status,409);
  assert.equal((await hit(matrixRoute+"/"+rid)).status,404);assert.equal((await hit(rankRoute+"/"+id)).status,404);
  const no=await (await hit(path+"/preview/2")).json(),yes=await(await hit(path+"/preview/2?sources=eligible")).json();
  assert.equal(no.schema,13);assert.equal(yes.snapshot.schema,6);assert.deepEqual(no.snapshot.citations,[]);assert.equal(yes.snapshot.citations.length,1);
  assert.deepEqual(yes.snapshot.rows[0].cells,[{state:"registered",value:0,rank:1},{state:"not-entered",value:null,rank:null}]);assert.equal(yes.snapshot.rows[1].cells[0].state,"missing");
  const req=decision(lib,id,2,13,yes.digest,true);
  assert.equal((await hit(path,{...req,includePublicSources:false})).status,409);assert.equal((await hit(path,{...req,confirmUpgrade:true})).status,422);
  assert.deepEqual((await(await hit(path)).json()).publications,[]);assert.equal((await hit(path+"/2")).status,404);
  const response=await hit(path,req);assert.equal(response.status,200);const first=await response.json(),bytes=combinationMatrixBody(first.snapshot);
  assert.equal(first.edition,1);assert.equal(first.digest,sha(bytes));assert.equal(first.confirmation.includePublicSources,true);assert.doesNotMatch(bytes,/private-|confirmedLibrary/);
  assert.deepEqual(await(await hit(path+"/2")).json(),first);assert.deepEqual(await(await hit(path,req)).json(),first);
  assert.equal((await hit(path,decision(lib,id,2,13,no.digest,false))).status,409);assert.throws(()=>s.publishMatrix(id,2),{code:"VERSION_CONFLICT"});
  assert.deepEqual(s.publications(id,"matrix"),{id,versions:[1]});assert.deepEqual(s.publication(id,1,"matrix"),legacy);assert.equal(s.publication(id,2,"matrix"),null);
  assert.deepEqual(s.combinationRankingPublication(rid,1),oldRank);assert.equal(s.combinationRankingPublication(id,2),null);assert.equal(s.combinationMatrixPublication(rid,1),null);
  assert.equal(ddl(db),oldDDL);assert.equal(JSON.stringify(db.prepare("SELECT * FROM revisions ORDER BY id,version").all()),originals);
  assert.equal(JSON.stringify(db.prepare("SELECT * FROM work_publications WHERE NOT(id=? AND version=2) ORDER BY id,version").all(id)),archived);
  assert.equal(JSON.stringify(db.prepare("SELECT * FROM combination_publication_consents WHERE id=?").get(rid)),rankConsent);
  const head=s.get(id)!;assert.equal(readMatrixFile(String(head.body.document)).spec.rows[0].values[1],9);
  add(s,id,2,matrix(id,true,3));assert.equal((await hit(path,req)).status,409);const updated=await(await hit(path+"/preview/3")).json();
  const second=await(await hit(path,decision(lib,id,3,13,updated.digest,false))).json();assert.equal(second.edition,2);assert.deepEqual(second.snapshot.citations,[]);
  assert.deepEqual((await(await hit(path)).json()).publications.map((r:{version:number;edition:number})=>[r.version,r.edition]),[[3,2],[2,1]]);
  const rawRow=db.prepare("SELECT * FROM work_publications WHERE id=? AND version=2").get(id)!;
  const v2:Snapshot={id,version:2,body:head.body};assert.equal(checkedCombinationMatrixRecord(db,rawRow,v2).digest,first.digest);
  const alternate={...v2,body:{...v2.body,document:matrix(id,true,3).document}};
  assert.equal(decodeCombinationMatrix(bytes).rows[0].cells[0].value,0);assert.throws(()=>checkedCombinationMatrixRecord(db,rawRow,alternate),{code:"INVALID"});
  const backup=s.backup(),other=join(parent,"restored");restore(backup,other);const copy=opened(other);try{
    assert.notEqual(copy.lib,lib);assert.equal((await copy.hit(path+"/2",undefined,lib)).status,409);
    const historical=await(await copy.hit(path+"/2")).json();assert.equal(combinationMatrixBody(historical.snapshot),bytes);assert.equal(historical.confirmation.library,lib);assert.equal(historical.library,copy.lib);
  }finally{copy.s.close();}s.close();app=opened(dir);assert.deepEqual(await(await app.hit(path+"/2")).json(),first);
});
test("first matrix publication on v5 is a separately approved upgrade; declined choices, wrong scope and stale version create no edition",async t=>{
  const dir=join(root(),"first"),{s,lib,hit}=opened(dir),id="first-raw",path=matrixRoute+"/"+id;t.after(()=>s.close());
  add(s,id,0,matrix(id,true));const db=readDb(dir);t.after(()=>db.close());const old=ddl(db);
  const left=await(await hit(path+"/preview/1")).json(),right=await(await hit(path+"/preview/1?sources=eligible")).json();
  assert.equal(left.schema,5);assert.notEqual(left.digest,right.digest);assert.deepEqual((await(await hit(path)).json()).publications,[]);
  const req=decision(lib,id,1,5,right.digest,true);for(const [bad,code] of [[{...req,baseVersion:2},409],[{...req,confirmLocal:false},422],[{...req,includePublicSources:false},409],
    [{...req,expectedSchema:12},409],[{...req,workId:"other"},409]] as const)assert.equal((await hit(path,bad)).status,code);
  assert.equal(ddl(db),old);assert.equal(db.prepare("PRAGMA user_version").get()?.user_version,5);
  const ok=await hit(path,req);assert.equal(ok.status,200);const record=await ok.json();assert.equal(record.confirmation.expectedSchema,5);assert.equal(record.confirmation.confirmUpgrade,true);
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version,13);assert.equal(s.get(id)?.version,1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM combination_publication_consents").get()?.n,1);assert.equal(db.prepare("SELECT COUNT(*) n FROM work_publications").get()?.n,1);
  assert.deepEqual(await(await hit(path+"/1")).json(),record);
});

test("ordinary shared client freezes a matrix in existing v13 with explicit eligible-source consent, lost response and restored historical identity",async t=>{
  const parent=root(),dir=join(parent,"client"),first=opened(dir),rid="other-rank",id="matrix-client";let live=first,owns=first.lib;
  add(first.s,rid,0,rank(rid));const rprev=first.s.previewCombinationRankingPublication(rid,1,false)!;
  const old=first.s.publishCombinationRanking(rid,decision(owns,rid,1,rprev.schema,rprev.digest,false))!;assert.ok(old);
  add(first.s,id,0,matrix(id,true));
  const oldFetch=globalThis.fetch,oldStorage=Object.getOwnPropertyDescriptor(globalThis,"localStorage"),markers=new Map<string,string>();
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:(k:string)=>markers.get(k)??null,setItem:(k:string,v:string)=>markers.set(k,v),removeItem:(k:string)=>markers.delete(k)}});
  bindLibrary(owns);t.after(()=>{bindLibrary();globalThis.fetch=oldFetch;if(oldStorage)Object.defineProperty(globalThis,"localStorage",oldStorage);else Reflect.deleteProperty(globalThis,"localStorage");live.s.close();});
  let posts=0,lose=true;const methods:string[]=[];
  globalThis.fetch=async(input,init)=>{const u=new URL(String(input),"http://local.synthetic"),m=init?.method??"GET";assert.ok(u.pathname.startsWith(apiPrefix+matrixRoute));methods.push(m);
    const rsp=await live.hit(u.pathname.slice(apiPrefix.length)+u.search,m==="POST"?JSON.parse(String(init?.body)):undefined,new Headers(init?.headers).get("X-WildBench-Library"));
    if(m==="POST"){posts++;if(lose){lose=false;assert.equal(rsp.status,200);throw new Error("synthetic lost successful receipt");}}return rsp;};
  const target:WorkSummary={id,version:1,title:"合成原格发布",kind:"matrix",updatedAt:"2026-01-01T00:00:00.000Z",count:2,trashed:false,lastOpened:null};
  const client=combinationPublicationClient(owns,target,()=>true);assert.deepEqual(await client.list(),[]);
  const defaultView=await client.preview(false);assert.equal(defaultView.schema,13);assert.equal(defaultView.snapshot.kind,"matrix");assert.deepEqual(defaultView.snapshot.citations,[]);
  const chosen=await client.preview(true);assert.equal(chosen.snapshot.kind,"matrix");if(chosen.snapshot.kind!=="matrix")assert.fail();
  assert.equal(chosen.snapshot.citations.length,1);assert.deepEqual(chosen.snapshot.rows[0].cells[1],{state:"not-entered",value:null,rank:null});
  const at=methods.length,saved=await client.save(chosen);assert.deepEqual(methods.slice(at),["POST","GET","GET"]);assert.equal(posts,1);assert.equal(markers.size,0);
  assert.equal(saved.snapshot.kind,"matrix");assert.equal(saved.confirmation.expectedSchema,13);assert.equal(saved.confirmation.confirmUpgrade,false);assert.equal(saved.confirmation.includePublicSources,true);
  assert.equal(combinationPublicBody(saved.snapshot),combinationPublicBody(chosen.snapshot));assert.equal(first.s.combinationRankingPublication(rid,1)?.digest,old.digest);
  const restoredDir=join(parent,"client-restored");restore(first.s.backup(),restoredDir);first.s.close();live=opened(restoredDir);owns=live.lib;bindLibrary(owns);
  const restored=await combinationPublicationClient(owns,target,()=>true).read(1);assert.equal(restored.confirmation.library,first.lib);assert.equal(restored.library,owns);assert.equal(restored.digest,saved.digest);assert.equal(posts,1);
});
