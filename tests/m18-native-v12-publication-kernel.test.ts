import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {nativeIndex,nativePreview,nativeRead,saveNative} from "../src/backend/work-library/native-publications";
import {checkedNativeRecord} from "../src/backend/work-library/native-visible-row";
import {verifyPublications} from "../src/backend/work-library/publications";
import type {DatabaseSync,Snapshot} from "../src/backend/work-library/store";
const unpack=(r:Record<string,unknown>):Snapshot=>({id:String(r.id),version:Number(r.version),body:JSON.parse(String(r.body))});
function fixture(t:TestContext) {
 const sqlite=process.getBuiltinModule("node:sqlite") as {DatabaseSync:new(name:string)=>DatabaseSync};
 const db=new sqlite.DatabaseSync(":memory:");t.after(()=>db.close());
 // Minimal real SQL fixture for the new kernel, not the main WorkStore verifier.
 // Separate integration tests use full historical production schemas.
 db.exec(`PRAGMA foreign_keys=ON;CREATE TABLE revisions(id TEXT,version INTEGER,operation_id TEXT UNIQUE,body TEXT,
    PRIMARY KEY(id,version));CREATE TABLE work_catalog(id TEXT PRIMARY KEY,version INTEGER,kind TEXT,trashed INTEGER);PRAGMA user_version=5;`);
 const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
 function put(id:string,version:number,values:(number|null)[]) {
   const doc={kind:"histogram",title:"PRIVATE-title",description:"PRIVATE-description",source:"PRIVATE-source",referenceUrl:"https://private.invalid/path",
     measure:{label:"耗时",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:false},edges:[-2,0,3],
     rows:values.map((value,i)=>({id:"PRIVATE-row-"+i,name:"PRIVATE-name",provider:"PRIVATE-provider",value}))};
   const body={id,kind:"chart",document:JSON.stringify(doc)};
   db.prepare("INSERT INTO revisions(id,version,operation_id,body) VALUES(?,?,?,?)").run(id,version,id+"-"+version,JSON.stringify(body));
   db.prepare("INSERT INTO work_catalog(id,version,kind,trashed) VALUES(?,?,'chart',0) ON CONFLICT(id) DO UPDATE SET version=excluded.version").run(id,version);
   return {id,version,body};
 }
 function request(id:string,v:number) {
   const p=nativePreview(db,id,v,unpack);assert.ok(p);
   return {baseVersion:v,expectedSchema:p.schema,expectedDigest:p.digest,confirmLocal:true,confirmUpgrade:p.schema<12};
 }
 const schema=()=>Number(db.prepare("PRAGMA user_version").get()!.user_version);
 const tables=()=>db.prepare("SELECT name FROM sqlite_schema ORDER BY name").all().map(r=>r.name);
 return {db,hash,put,request,schema,tables};
}
test("read/decline/stale/tampered digest create no tables; failure after SQL upgrade rolls all of it back",t=>{
 const {db,put,request,schema,tables}=fixture(t);
 put("A",1,[-9,-2,0,3,8,null]);const original=tables();
 assert.deepEqual(nativeIndex(db,"A",unpack),{schema:5,id:"A",publications:[]});assert.equal(nativeRead(db,"A",1,unpack),null);
 const yes=request("A",1);
 for(const bad of [{...yes,confirmLocal:false},{...yes,confirmUpgrade:false},{...yes,unexpected:1}]){
   assert.throws(()=>saveNative(db,"A",bad,unpack,()=>assert.fail("unconfirmed migration")),{code:"INVALID"});
 }
 for(const bad of [{...yes,baseVersion:2},{...yes,expectedSchema:9},{...yes,expectedDigest:"0".repeat(64)}]){
   assert.throws(()=>saveNative(db,"A",bad,unpack,()=>assert.fail("stale migration")),{code:"VERSION_CONFLICT"});
 }
 let checks=0;assert.throws(()=>saveNative(db,"A",yes,unpack,()=>{if(++checks===2)throw new Error("post-verify abort");}),/post-verify abort/);
 assert.equal(checks,2);assert.equal(schema(),5);assert.deepEqual(tables(),original);
});
test("A/v1 survives new values, independent copy, receipt loss, restart-style reread and direct forged projection",t=>{
 const {db,hash,put,request,schema}=fixture(t);
 const source=put("A",1,[-9,-2,0,3,8,null]),firstInput=request("A",1);let verifies=0;
 const check=()=>{if(schema()>=6)verifyPublications(db,unpack);verifies++;};
 const a=saveNative(db,"A",firstInput,unpack,check);assert.ok(a);assert.equal(verifies,2);assert.equal(a.edition,1);assert.equal(a.schema,12);
 assert.deepEqual(saveNative(db,"A",firstInput,unpack,check),a);assert.equal(verifies,2);
 const portable=JSON.stringify(a.snapshot);assert.equal(a.digest,hash(portable));assert.doesNotMatch(portable,/PRIVATE|https:|referenceUrl|rowId/);
 assert.equal(a.snapshot.chart.kind,"histogram");if(a.snapshot.chart.kind!=="histogram")throw Error("shape");
 assert.deepEqual(a.snapshot.chart.counts,[1,2]);
 const f={...a.snapshot,chart:{...a.snapshot.chart,counts:[2,1]}},body=JSON.stringify(f);
 assert.throws(()=>checkedNativeRecord({...a,body,digest:hash(body)},source),{code:"INVALID"});
 put("A",2,[-9,-2,0,-1,8,null]);const second=saveNative(db,"A",request("A",2),unpack,check);assert.ok(second);
 put("B",1,[-9,-2,0,3,8,null]);const copy=saveNative(db,"B",request("B",1),unpack,check);assert.ok(copy);
 assert.equal(copy.edition,1);assert.equal(copy.digest,a.digest);assert.equal(second.edition,2);assert.notEqual(second.digest,a.digest);
 assert.deepEqual(nativeRead(db,"A",1,unpack),a);assert.deepEqual(nativeRead(db,"A",2,unpack),second);
 assert.deepEqual(nativeIndex(db,"A",unpack)?.publications.map(p=>[p.version,p.edition]),[[2,2],[1,1]]);
 assert.deepEqual(nativeIndex(db,"B",unpack)?.publications.map(p=>p.version),[1]);
 assert.throws(()=>saveNative(db,"A",firstInput,unpack,check),{code:"VERSION_CONFLICT"});assert.equal(verifies,2);
 assert.throws(()=>db.prepare("UPDATE work_publications SET digest=? WHERE id=? AND version=1").run(a.digest,"A"),/cannot be updated/i);
 verifyPublications(db,unpack);
 db.prepare("UPDATE work_catalog SET trashed=1 WHERE id=?").run("A");
 assert.equal(nativeRead(db,"A",1,unpack),null);assert.equal(nativeIndex(db,"A",unpack),null);
 assert.deepEqual(nativeRead(db,"B",1,unpack),copy);
});
test("an existing ordinary chart has an empty history without gaining publication rights",t=>{
 const {db,put,request,tables}=fixture(t);
 const original=put("A",1,[0,1,null]),yes=request("A",1),before=tables();
 const {measure,title,description,source,referenceUrl}=JSON.parse(original.body.document);
 const document=JSON.stringify({kind:"box",measure,title,description,source,referenceUrl,
   rows:[{name:"A",provider:"Example",low:0,q1:1,median:2,q3:3,high:4}]});
 db.prepare("UPDATE revisions SET body=? WHERE id='A'").run(JSON.stringify({...original.body,document}));
 assert.deepEqual(nativeIndex(db,"A",unpack),{schema:5,id:"A",publications:[]});
 assert.equal(nativeIndex(db,"missing",unpack),null);
 assert.equal(nativePreview(db,"A",1,unpack),null);
 assert.equal(saveNative(db,"A",yes,unpack,()=>{}),null);
 assert.equal(nativeRead(db,"A",1,unpack),null);
 assert.deepEqual(tables(),before);
});
test("an ordinary conversion away from a native kind keeps sealed editions readable but cannot create another",t=>{
 const {db,put,request}=fixture(t);const orig=put("A",1,[0,1,null]),yes=request("A",1);
 const first=saveNative(db,"A",yes,unpack,()=>{});assert.ok(first);
 const real=JSON.parse(orig.body.document);
 const converted={...real,kind:"box",measure:real.measure,rows:[{name:"普通旧图",provider:"合成",low:0,q1:1,median:2,q3:3,high:4}]};
 delete converted.edges;
 const body=JSON.stringify({id:"A",kind:"chart",document:JSON.stringify(converted)});
 db.prepare("INSERT INTO revisions(id,version,operation_id,body) VALUES('A',2,'new-shape',?)").run(body);
 db.exec("UPDATE work_catalog SET version=2 WHERE id='A'");
 assert.equal(nativePreview(db,"A",2,unpack),null);
 assert.equal(saveNative(db,"A",{...yes,expectedSchema:12,baseVersion:2},unpack,()=>{}),null);
 assert.deepEqual(nativeRead(db,"A",1,unpack),first);
 assert.deepEqual(nativeIndex(db,"A",unpack)?.publications.map(p=>[p.edition,p.version]),[[1,1]]);
 db.exec("UPDATE work_catalog SET trashed=1 WHERE id='A'");
 assert.equal(nativeRead(db,"A",1,unpack),null);
});
