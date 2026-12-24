import assert from "node:assert/strict";
import {test} from "node:test";
import {createHash} from "node:crypto";
import {loadNativePublicationIndex,loadNativePublicationPreview,loadNativePublicationReceipt,
 NativePublicationHttpError,readNativePublicationIndex,verifyNativePublication} from "../src/app/builder/chart-library/native-chart-publication-client";
import {nativeVisibleBody,readNativeVisiblePublication} from "../src/shared/charts/native-visible-publication";
import {bindLibrary,joinedHeaders} from "../src/app/builder/work-session-headers";
import {apiPrefix} from "../src/shared/import-api";
import {nativeChartPublicationRoute} from "../src/shared/native-chart-publication-route";
const owner={library:"library-a",id:"chart-a",version:3};
const snapshot=readNativeVisiblePublication({schema:4,kind:"chart",chart:{kind:"histogram",
 measure:{label:"耗时",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:false},
 edges:[-2,0,3],counts:[1,2],below:1,above:1,missing:1,total:6}});
const digest=createHash("sha256").update(nativeVisibleBody(snapshot),"utf8").digest("hex");
const stamp={version:2,edition:1,digest,publishedAt:"2026-01-01T00:00:00.000Z"};
const record={library:owner.library,id:owner.id,schema:12,snapshot,...stamp};
test("browser exact receipt checks library, source version, v12, canonical bytes and history ordering",async()=>{
 const receipt=await verifyNativePublication(record,owner,2,true);assert.equal(receipt.digest,digest);
 const pre=await verifyNativePublication({library:owner.library,id:owner.id,schema:8,version:3,digest,snapshot},owner,3,false);assert.equal(pre.schema,8);
 for(const v of [{...record,schema:11},{...record,digest:"f".repeat(64)},{...record,library:"other"},{...record,version:4},{...record,id:"other"},{...record,snapshot:{...snapshot,suspicious:"x"}}]){
  await assert.rejects(()=>verifyNativePublication(v,owner,v.version,true));
 }
 const listing={library:owner.library,id:owner.id,schema:12,publications:[{...stamp,edition:2,version:3},stamp]};
 assert.deepEqual(readNativePublicationIndex(listing,owner).publications.map(x=>x.version),[3,2]);
 assert.deepEqual(readNativePublicationIndex({...listing,schema:8,publications:[]},owner).publications,[]);
 for(const v of [{...listing,schema:8},{...listing,publications:[stamp,{...stamp,edition:2,version:3}]},{...listing,publications:[{...stamp,version:4}]}])assert.throws(()=>readNativePublicationIndex(v,owner));
});

test("named snapshot readers make one owner-bound GET, preserve HTTP and digest errors, and cannot submit",async t=>{
 const old=joinedHeaders()["X-WildBench-Library"],signal=new AbortController().signal;
 const wire:string[]=[],base=apiPrefix+nativeChartPublicationRoute+"/"+owner.id;
 let response:unknown,status=200,rebind=false;
 t.after(()=>bindLibrary(old));bindLibrary(owner.library);
 t.mock.method(globalThis,"fetch",async (url:unknown,init:RequestInit={})=>{
   assert.equal(init.method,"GET");assert.equal(init.body,undefined);assert.equal(init.cache,"no-store");
   assert.equal(new Headers(init.headers).get("X-WildBench-Library"),owner.library);
   assert.ok(init.signal instanceof AbortSignal);wire.push(String(url));
   if(rebind)bindLibrary("different-library");
   return new Response(JSON.stringify(response),{status});
 });
 response={library:owner.library,id:owner.id,schema:12,publications:[stamp]};
 assert.equal((await loadNativePublicationIndex(owner,signal)).publications[0].version,2);
 response={library:owner.library,id:owner.id,schema:12,version:owner.version,digest,snapshot};
 assert.equal((await loadNativePublicationPreview(owner,signal)).digest,digest);
 response=record;const oldEdition=await loadNativePublicationReceipt(owner,2,signal);
 assert.equal(oldEdition.publishedAt,stamp.publishedAt);assert.equal(oldEdition.edition,1);
 for(status of [404,403,409,503])await assert.rejects(()=>loadNativePublicationReceipt(owner,2,signal),
   e=>e instanceof NativePublicationHttpError&&e.status===status);
 status=200;response={...record,digest:"e".repeat(64)};
 await assert.rejects(()=>loadNativePublicationReceipt(owner,2,signal),/回执不完整/);
 response=record;rebind=true;
 await assert.rejects(()=>loadNativePublicationReceipt(owner,2,signal),/回执不完整/);
 assert.deepEqual(wire,[base,base+"/preview/3",...Array<string>(7).fill(base+"/2")]);
});
