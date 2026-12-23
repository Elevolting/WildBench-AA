import {after,test} from "node:test";
import {combinationPublicationClient} from "../src/app/builder/studio/combination-publication-client";
import {bindLibrary} from "../src/app/builder/work-session-headers";
import {apiPrefix} from "../src/shared/import-api";
import type {WorkSummary} from "../src/shared/work-library";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {createApi} from "../src/backend/api";
import {WorkStore,restore,type DatabaseSync,type Snapshot} from "../src/backend/work-library/store";
import {libraryIdentity} from "../src/backend/work-library/identity";
import {readDataset} from "../src/shared/ranking";
import {combinationRankingPublicationRoute as route} from "../src/shared/combination-publication-route";
import {publicationSchema} from "../src/backend/work-library/publications";
import {evaluationSchema} from "../src/backend/work-library/evaluation-ledger";
import {reviewSchema} from "../src/backend/work-library/reviews";
import {folderSchema} from "../src/backend/work-library/folders";
import {saveCombination,combinationPreview} from "../src/backend/work-library/combination-publications";
import {checkedCombinationRecord} from "../src/backend/work-library/combination-publication-record";
import {decodeCombinationRanking,combinationRankingBody} from "../src/shared/participant-ranking-publication";
import {readNativePublicationIndex,verifyNativePublication} from "../src/app/builder/chart-library/native-chart-publication-client";
import {readFolderDirectory} from "../src/shared/work-folders";
const sha=(s:string)=>createHash("sha256").update(s,"utf8").digest("hex");
const sqlite=process.getBuiltinModule("node:sqlite") as {DatabaseSync:new(path:string,opts?:{readOnly:boolean})=>DatabaseSync};
// Windows requires all test-local SQLite handles to close before directory removal.
const suiteRoot=mkdtempSync(join(tmpdir(),"m19-schema13-"));
after(()=>rmSync(suiteRoot,{recursive:true,force:true}));
function makeRoot(){return mkdtempSync(join(suiteRoot,"case-"));}
const model={kind:"model",catalogId:"private-card-id",provider:"私有成员资料",name:"同名模型",role:"生成",version:"1",effort:"high",serviceTier:null,endpoint:"private-endpoint",configuration:"private-config"};
const conf=(i:number)=>({schema:1,id:"private-entrant-"+i,displayName:"合成组合",mode:"sequence",members:[{...model,kind:"harness",name:"合成工具",role:"调度",catalogId:"private-harness"},model]});
function board(id:string,typed:boolean,v=7){
  const row=(i:number)=>({rowId:"private-row-"+i,name:"同名方案",provider:"合成",score:i?v:0,cost:null,publicApi:null,...(typed?{participant:conf(i)}:{}),
    originalMeasurement:{score:i?v:0,cost:null,source:"合成原始记录",sourceUrl:"https://bench.example.org/public",...(typed?{participant:conf(i)}:{}),
      evaluation:{dataset:"合成数据集",datasetVersion:"1",task:"合成任务",date:"2026-01-01",sampleCount:40,sampleRef:"private-pool",modelVersion:"1"}}});
  return {id,updatedAt:"2026-01-01T00:00:00.000Z",customColors:{},dataset:readDataset(JSON.stringify({title:"合成单榜",metric:"原始分",source:"本地合成记录",sourceUrl:"#",models:[row(0),row(1)]}))};
}
function histogram(id:string){return {id,kind:"chart",document:JSON.stringify({kind:"histogram",title:"合成直方",description:"合成说明",source:"合成出处",referenceUrl:"https://example.org/hist",measure:{label:"耗时",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:false},edges:[-2,0,3],rows:[{id:"zero",name:"原始0",provider:"合成",value:0}]})};}
function start(dir:string){const s=new WorkStore(dir),lib=libraryIdentity(s).id,api=createApi({version:"test",buildId:"v13-local"},s);
  const hit=(url:string,body?:unknown,scope:string|null=lib)=>api.request("http://localhost"+url,{method:body===undefined?"GET":"POST",
    headers:{"X-WildBench-Sample":"1","content-type":"application/json",...(scope==null?{}:{"X-WildBench-Library":scope})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {s,lib,hit};
}
const add=(s:WorkStore,id:string,n:number,body:object)=>s.save({id,baseVersion:n,operationId:id+"-save-"+n,body:JSON.parse(JSON.stringify(body))});
const format=(base:string)=>readFileSync(join(base,"workspace.sqlite")).readUInt32BE(60);
const rows=(db:DatabaseSync,table:string)=>JSON.stringify(db.prepare("SELECT * FROM "+table+" ORDER BY 1,2").all());
function intent(lib:string,id:string,baseVersion:number,expectedSchema:number,expectedDigest:string,includePublicSources:boolean){
  return {library:lib,workId:id,baseVersion,expectedSchema,expectedDigest,includePublicSources,confirmLocal:true,confirmUpgrade:expectedSchema<13};
}

test("confirmed typed rank upgrades the same mixed library 12→13 once, keeps legacy bodies, separate choices, historical read, backup and isolation",async t=>{
  const root=makeRoot(),dir=join(root,"original");let live=start(dir);t.after(()=>live.s.close());
  const {s,lib,hit}=live,id="rank-source",chart="ordinary-chart";const path=route+"/"+id;
  add(s,id,0,board(id,false));const legacy=s.publishRanking(id,1,false);assert.ok(legacy);
  s.createFolder({folderId:"first-folder",name:"原文件夹",expectedSchema:8,confirmUpgrade:true});
  add(s,chart,0,histogram(chart));
  const np=s.previewNativeChartPublication(chart,1)!;const nr={baseVersion:1,expectedSchema:np.schema,expectedDigest:np.digest,confirmLocal:true,confirmUpgrade:true};
  const native=s.publishNativeChart(chart,nr);assert.ok(native);assert.equal(format(dir),12);
  add(s,id,1,board(id,true));
  const db=new sqlite.DatabaseSync(join(dir,"workspace.sqlite"),{readOnly:true});t.after(()=>db.close());
  const original={history:rows(db,"revisions"),pub:rows(db,"work_publications"),folders:rows(db,"work_folders")};
  assert.equal((await hit(path+"/preview/2",undefined,null)).status,403);assert.equal((await hit(path,undefined,"other-library")).status,409);
  assert.equal((await hit(path+"?sources=eligible")).status,400);assert.equal((await hit(path+"/preview/2?sources=eligible&sources=eligible")).status,400);
  const without=await (await hit(path+"/preview/2")).json(),withSources=await (await hit(path+"/preview/2?sources=eligible")).json();
  assert.equal(without.schema,12);assert.equal(without.snapshot.citations.length,0);assert.equal(withSources.snapshot.citations.length,2);
  assert.notEqual(withSources.digest,without.digest);assert.equal((await hit(path+"/2")).status,404);
  const yes=intent(lib,id,2,12,withSources.digest,true);
  for(const [bad,code] of [[{...yes,confirmUpgrade:false},422],[{...yes,sourcePolicy:"none"},422],[{...yes,workId:"other"},409],
    [{...yes,library:"other"},409],[{...yes,expectedSchema:11},409],[{...yes,baseVersion:1},409],
    [{...yes,includePublicSources:false},409],[{...yes,expectedDigest:"0".repeat(64)},409]] as const)assert.equal((await hit(path,bad)).status,code);
  assert.equal(format(dir),12);assert.deepEqual(rows(db,"work_publications"),original.pub);assert.deepEqual(rows(db,"revisions"),original.history);
  assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name='combination_publication_consents'").get(),undefined);
  const post=await hit(path,yes);assert.equal(post.status,200);const a=await post.json();assert.equal(format(dir),13);assert.equal(a.edition,1);
  const first=JSON.stringify(a.snapshot);assert.equal(sha(first),yes.expectedDigest);assert.doesNotMatch(first,/private-|confirmedLibrary|expectedDigest/);
  assert.deepEqual(a.confirmation,{library:lib,expectedDigest:yes.expectedDigest,expectedSchema:12,includePublicSources:true,confirmLocal:true,confirmUpgrade:true});
  assert.equal(rows(db,"revisions"),original.history);assert.equal(rows(db,"work_folders"),original.folders);
  assert.equal(rows(db,"combination_publication_consents").includes("private-"),false);
  assert.deepEqual(JSON.parse(original.pub),db.prepare("SELECT * FROM work_publications WHERE id<>? OR version<>2 ORDER BY 1,2").all(id).map(x=>({...x})));
  assert.deepEqual((await (await hit(path+"/2")).json()),a);assert.deepEqual(await (await hit(path,yes)).json(),a);
  assert.equal((await hit(path,{...yes,includePublicSources:false,expectedDigest:without.digest})).status,409);
  assert.deepEqual(s.publications(id,"ranking"),{id,versions:[1]});assert.deepEqual(s.publication(id,1,"ranking"),legacy);assert.equal(s.publication(id,2,"ranking"),null);
  assert.throws(()=>s.publishRanking(id,2,true),{code:"VERSION_CONFLICT"});
  const ni=readNativePublicationIndex({...s.nativeChartPublications(chart),library:lib},{id:chart,library:lib,version:1});assert.equal(ni.schema,13);
  const oldNative=await verifyNativePublication({...s.nativeChartPublication(chart,1),library:lib},{id:chart,library:lib,version:1},1,true);
  assert.equal(oldNative.digest,native.digest);assert.equal(s.publishNativeChart(chart,nr)?.schema,13);
  const fl=await (await hit("/work-folders")).json();assert.equal(readFolderDirectory(fl,lib).folders[0].id,"first-folder");
  add(s,id,2,board(id,true,8));const nx=await (await hit(path+"/preview/3")).json();const second=await(await hit(path,intent(lib,id,3,13,nx.digest,false))).json();
  assert.equal(second.edition,2);assert.equal(second.confirmation.confirmUpgrade,false);assert.equal(second.snapshot.citations.length,0);
  assert.deepEqual((await(await hit(path)).json()).publications.map((x:{version:number;edition:number})=>[x.version,x.edition]),[[3,2],[2,1]]);
  const old=await (await hit(path+"/2")).json();assert.equal(JSON.stringify(old.snapshot),first);
  assert.equal((await hit(path,yes)).status,409);assert.equal(s.get(id)?.version,3);
  const backup=s.backup(),newDir=join(root,"restored");restore(backup,newDir);const restored=start(newDir);try{
    assert.notEqual(restored.lib,lib);assert.equal((await restored.hit(path+"/2",undefined,lib)).status,409);
    const archived=await (await restored.hit(path+"/2")).json();assert.equal(JSON.stringify(archived.snapshot),first);
    assert.equal(archived.confirmation.library,lib);assert.equal(archived.library,restored.lib);
  }finally{restored.s.close();}
  live.s.close();live=start(dir);const cold=await (await live.hit(path+"/2")).json();assert.deepEqual(cold,a);
});
test("a first confirmed v5→13 transaction rolls all DDL and both inserts back together; independent consent and exact historical reprojection are both necessary",t=>{
  const root=makeRoot(),dir=join(root,"library"),{s,lib}=start(dir),id="rank";add(s,id,0,board(id,true));s.close();
  const db=new sqlite.DatabaseSync(join(dir,"workspace.sqlite"));t.after(()=>db.close());db.exec("PRAGMA foreign_keys=ON");
  const unpack=(row:Record<string,unknown>):Snapshot=>({id:String(row.id),version:Number(row.version),body:JSON.parse(String(row.body))});
  const snap=combinationPreview(db,id,1,false,unpack)!;const req=intent(lib,id,1,5,snap.digest,false),before=rows(db,"sqlite_schema");
  let calls=0;
  assert.throws(()=>saveCombination(db,lib,id,req,unpack,()=>{if(++calls===2)throw new Error("injected final deep-check refusal");}),/injected final/);
  assert.equal(calls,2);assert.equal(format(dir),5);assert.equal(rows(db,"sqlite_schema"),before);assert.equal(db.prepare("SELECT count(*) AS n FROM revisions").get()?.n,1);
  const result=saveCombination(db,lib,id,req,unpack,()=>{});assert.ok(result);
  const row=db.prepare("SELECT * FROM work_publications").get()!,source=unpack(db.prepare("SELECT * FROM revisions").get()!);
  const fresh=decodeCombinationRanking(String(row.body));
  const altered={...fresh,rows:fresh.rows.map((r,i)=>i!==0?r:{...r,composition:{...r.composition!,members:r.composition!.members.map((m,i)=>i===0?{...m,role:"另一角色"}:m)}})};
  const alt=combinationRankingBody(altered);assert.notEqual(alt,row.body);assert.equal(decodeCombinationRanking(alt).rows[0].composition?.members[0].role,"另一角色");
  assert.throws(()=>checkedCombinationRecord(db,{...row,body:alt,digest:sha(alt)},source),{code:"INVALID"});
  const changed=unpack({...source,body:JSON.stringify(board(id,true,11))});assert.throws(()=>checkedCombinationRecord(db,row,changed),{code:"INVALID"});
  for(const sql of ["UPDATE combination_publication_consents SET includePublicSources=1","DELETE FROM combination_publication_consents",
    "INSERT OR REPLACE INTO combination_publication_consents SELECT * FROM combination_publication_consents"])assert.throws(()=>db.exec(sql));
  assert.deepEqual(checkedCombinationRecord(db,row,source).snapshot,fresh);
});
test("each recognized intervening historical SQLite schema is left intact on preview and reaches v13 only on confirmed publication",()=>{
  const root=makeRoot();
  for(const original of [6,7,8,9,10,11]){
    const dir=join(root,"format-"+original),initial=start(dir),id="board";add(initial.s,id,0,board(id,true));initial.s.close();
    const file=join(dir,"workspace.sqlite"),db=new sqlite.DatabaseSync(file);
    try{
      db.exec("BEGIN");for(const sql of [...publicationSchema,...(original>=9?evaluationSchema:[]),...(original>=10?reviewSchema:[]),...(original>=11?folderSchema:[])])db.exec(sql);
      db.exec("PRAGMA user_version="+original);db.exec("COMMIT");
    }finally{db.close();}
    const {s,lib}=start(dir);try{
      const p=s.previewCombinationRankingPublication(id,1,false)!;assert.equal(p.schema,original);assert.equal(format(dir),original);
      assert.deepEqual(s.combinationRankingPublications(id)?.publications,[]);
      const result=s.publishCombinationRanking(id,intent(lib,id,1,original,p.digest,false));assert.ok(result);
      assert.equal(format(dir),13);assert.equal(result.edition,1);assert.equal(result.confirmation.expectedSchema,original);
      assert.equal(result.confirmation.includePublicSources,false);assert.equal(result.digest,sha(JSON.stringify(result.snapshot)));
      assert.equal(s.get(id)?.version,1);
    }finally{s.close();}
  }
});

test("ordinary combination publication client and real local Hono agree on v13 consent, once-only POST and restored historical identity",async t=>{
  const root=makeRoot(),dir=join(root,"client"),first=start(dir),id="rank-client";add(first.s,id,0,board(id,true));
  let live=first,owns=first.lib;const originalFetch=globalThis.fetch,oldStorage=Object.getOwnPropertyDescriptor(globalThis,"localStorage"),markers=new Map<string,string>();
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:(k:string)=>markers.get(k)??null,setItem:(k:string,v:string)=>markers.set(k,v),removeItem:(k:string)=>markers.delete(k)}});
  bindLibrary(owns);t.after(()=>{bindLibrary();globalThis.fetch=originalFetch;if(oldStorage)Object.defineProperty(globalThis,"localStorage",oldStorage);else Reflect.deleteProperty(globalThis,"localStorage");live.s.close();});
  let posts=0,loseOnce=true;const methods:string[]=[];
  globalThis.fetch=async(input,init)=>{const u=new URL(String(input),"http://local.synthetic"),m=init?.method??"GET";assert.ok(u.pathname.startsWith(apiPrefix));methods.push(m);
    const r=await live.hit(u.pathname.slice(apiPrefix.length)+u.search,m==="POST"?JSON.parse(String(init?.body)):undefined,new Headers(init?.headers).get("X-WildBench-Library"));
    if(m==="POST"){posts++;if(loseOnce){loseOnce=false;assert.equal(r.status,200);throw new Error("synthetic lost HTTP success response");}}return r;};
  const target:WorkSummary={id,version:1,title:"合成单榜",kind:"ranking",updatedAt:"2026-01-01T00:00:00.000Z",count:2,trashed:false,lastOpened:null};
  const client=combinationPublicationClient(owns,target,()=>true);
  assert.deepEqual(await client.list(),[]);const preview=await client.preview(false);assert.equal(preview.schema,5);assert.deepEqual(preview.snapshot.citations,[]);assert.equal(format(dir),5);
  assert.equal((await client.preview(true)).snapshot.citations.length,2);assert.equal(format(dir),5);
  const startAt=methods.length,record=await client.save(preview);assert.deepEqual(methods.slice(startAt),["POST","GET","GET"]);assert.equal(posts,1);assert.equal(format(dir),13);assert.equal(markers.size,0);assert.equal(record.confirmation.includePublicSources,false);
  assert.equal((await client.list())[0].digest,record.digest);assert.equal((await client.read(1)).confirmation.library,owns);
  const restoredDir=join(root,"restored-client");restore(first.s.backup(),restoredDir);first.s.close();live=start(restoredDir);owns=live.lib;bindLibrary(owns);
  assert.notEqual(owns,first.lib);const restored=await combinationPublicationClient(owns,target,()=>true).read(1);
  assert.equal(restored.library,owns);assert.equal(restored.confirmation.library,first.lib);assert.equal(restored.digest,record.digest);assert.equal(posts,1);
});
