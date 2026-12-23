import assert from "node:assert/strict";
import {test} from "node:test";
import {nativeChartPublicationRoutes} from "../src/backend/work-library/native-chart-publication-routes";
import type {WorkStore} from "../src/backend/work-library/store";
const LIB="library-a",ID="work-a",DIGEST="e".repeat(64);
test("native publication route only accepts fixed explicit local intent; GET never calls mutation",async()=>{
 const calls:string[]=[];let input:unknown;
 const fake={
  nativeChartPublications:(id:string)=>{calls.push("list:"+id);return {schema:5,id,publications:[]};},
  previewNativeChartPublication:(id:string,v:number)=>{calls.push("preview:"+id+":"+v);return {schema:5,id,version:v,digest:DIGEST,snapshot:{}};},
  nativeChartPublication:(id:string,v:number)=>{calls.push("read:"+id+":"+v);return null;},
  publishNativeChart:(id:string,raw:unknown)=>{calls.push("write:"+id);input=raw;return {schema:12,id,version:1,digest:DIGEST,snapshot:{},edition:1,publishedAt:"2026-01-01T00:00:00.000Z"};},
 } as unknown as WorkStore;
 const router=nativeChartPublicationRoutes(fake,LIB);
 const req=(path:string,headers:Record<string,string>={},body?:unknown)=>router.request("http://127.0.0.1:3000"+path,{
  method:body===undefined?"GET":"POST",headers:{"X-WildBench-Sample":"1",...headers,...(body===undefined?{}:{"Content-Type":"application/json"})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})
 });
 const hdr={"X-WildBench-Library":LIB};
 assert.equal((await req("/"+ID)).status,403);
 assert.equal((await req("/"+ID,{"X-WildBench-Library":"other-lib"})).status,409);
 assert.equal((await req("/"+ID+"?ignored=1",hdr)).status,400);
 assert.equal((await req("/"+ID+"/preview/01",hdr)).status,422);
 assert.equal((await req("/"+ID+"/preview/1",{...hdr,Origin:"https://foreign.invalid"})).status,403);
 assert.deepEqual(calls,[]);
 assert.equal((await req("/"+ID,hdr)).status,200);
 assert.equal((await req("/"+ID+"/preview/1",hdr)).status,200);
 assert.equal((await req("/"+ID+"/1",hdr)).status,404);
 const allowed={baseVersion:1,expectedSchema:5,expectedDigest:DIGEST,confirmLocal:true,confirmUpgrade:true};
 for(const invalid of [{...allowed,confirmUpgrade:false},{...allowed,confirmLocal:false},{...allowed,snapshot:{}},{...allowed,expectedDigest:"bad"},{...allowed,baseVersion:0}]){
  assert.equal((await req("/"+ID,hdr,invalid)).status,422);
 }
 assert.deepEqual(calls,["list:"+ID,"preview:"+ID+":1","read:"+ID+":1"]);
 const result=await req("/"+ID,hdr,allowed);assert.equal(result.status,200);assert.equal(result.headers.get("cache-control"),"no-store");
 assert.deepEqual(input,allowed);assert.deepEqual(calls,["list:"+ID,"preview:"+ID+":1","read:"+ID+":1","write:"+ID]);
 assert.equal((await result.json()).library,LIB);
});
