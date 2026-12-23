import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {nativeIndex,nativePreview,nativeRead,saveNative} from "../src/backend/work-library/native-publications";
import {verifyPublications} from "../src/backend/work-library/publications";
import {readChartDocument,serializeChartDocument} from "../src/shared/charts/chart-document";
import type {DatabaseSync,Snapshot} from "../src/backend/work-library/store";

test("same-bin raw change: equal visible digest is not equal source-version authority or edition identity",t=>{
 const sqlite=process.getBuiltinModule("node:sqlite") as {DatabaseSync:new(name:string)=>DatabaseSync};
 const db=new sqlite.DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("PRAGMA foreign_keys=ON;CREATE TABLE revisions(id TEXT,version INTEGER,operation_id TEXT UNIQUE,body TEXT,PRIMARY KEY(id,version));CREATE TABLE work_catalog(id TEXT PRIMARY KEY,version INTEGER,kind TEXT,trashed INTEGER);PRAGMA user_version=5;");
 const id="same-bin",unpack=(r:Record<string,unknown>):Snapshot=>({id:String(r.id),version:Number(r.version),body:JSON.parse(String(r.body))});
 const sha=(s:string)=>createHash("sha256").update(s,"utf8").digest("hex");
 const raw=(value:number)=>serializeChartDocument(readChartDocument(JSON.stringify({kind:"histogram",title:"同箱对照",description:"只改一个原值",source:"合成",referenceUrl:"#",
   measure:{label:"耗时",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:false},edges:[1,9],rows:[{id:"rowA",name:"甲",provider:"合成",value}]})));
 const source=(v:number,d:string)=>{
   db.prepare("INSERT INTO revisions VALUES(?,?,?,?)").run(id,v,"edit"+v,JSON.stringify({id,kind:"chart",document:d}));
   db.prepare("INSERT INTO work_catalog VALUES(?,?,'chart',0) ON CONFLICT(id) DO UPDATE SET version=excluded.version").run(id,v);
 };
 const savedSource=(v:number)=>unpack(db.prepare("SELECT id,version,body FROM revisions WHERE id=? AND version=?").get(id,v)!).body.document;
 const preview=(v:number)=>{const p=nativePreview(db,id,v,unpack);assert.ok(p);return p;};
 const req=(p:ReturnType<typeof preview>)=>({baseVersion:p.version,expectedSchema:p.schema,expectedDigest:p.digest,confirmLocal:true,confirmUpgrade:p.schema<12});
 const verify=()=>{if(Number(db.prepare("PRAGMA user_version").get()?.user_version)>=6)verifyPublications(db,unpack);};
 const stored=()=>db.prepare("SELECT id,version,digest,publishedAt,body FROM work_publications WHERE id=? ORDER BY version").all(id);
 const changes=()=>Number(db.prepare("SELECT total_changes() AS n").get()?.n);
 const av=raw(2.25),bv=raw(2.50);assert.notEqual(av,bv);
 source(1,av);const first=saveNative(db,id,req(preview(1)),unpack,verify);assert.ok(first);
 const s1=stored();assert.equal(s1.length,1);
 const old=req(preview(1)); // Preview again AFTER upgrading, so stale failure cannot be attributed to schema mismatch.
 source(2,bv);const p2=preview(2),next=req(p2);assert.equal(old.expectedSchema,12);assert.equal(next.expectedSchema,12);
 assert.equal(old.expectedDigest,next.expectedDigest);assert.deepEqual({...old,baseVersion:2},next);
 assert.equal(savedSource(1),av);assert.equal(savedSource(2),bv);assert.notEqual(sha(av),sha(bv));
 const n=changes();assert.throws(()=>saveNative(db,id,old,unpack,verify),{code:"VERSION_CONFLICT"});
 assert.deepEqual(stored(),s1);assert.equal(changes(),n);assert.equal(nativeRead(db,id,2,unpack),null);assert.equal(db.isTransaction,false);
 const second=saveNative(db,id,next,unpack,verify);assert.ok(second);const s2=stored();assert.equal(s2.length,2);assert.deepEqual(s2[0],s1[0]);
 assert.equal(s2[0].body,s2[1].body);assert.equal(sha(String(s2[0].body)),first.digest);assert.equal(second.digest,first.digest);
 assert.equal(second.snapshot.chart.kind,"histogram");if(second.snapshot.chart.kind!=="histogram")throw Error("wrong type");
 assert.deepEqual(second.snapshot.chart.counts,[1]);assert.doesNotMatch(String(s2[0].body),/2\.25|2\.5|rowA/);
 assert.deepEqual(nativeRead(db,id,1,unpack),first);assert.deepEqual(nativeRead(db,id,2,unpack),second);
 assert.deepEqual(nativeIndex(db,id,unpack)?.publications.map(v=>[v.version,v.edition,v.digest]),[[2,2,first.digest],[1,1,first.digest]]);
 const done=changes();assert.deepEqual(saveNative(db,id,next,unpack,verify),second);assert.deepEqual(stored(),s2);assert.equal(changes(),done);
 verify();assert.equal(savedSource(1),av);assert.equal(savedSource(2),bv);
});
