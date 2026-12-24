import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {benchmarkParticipantKey,readBenchmarkParticipant} from "../src/shared/benchmark-participant";
import {fixedCopyIntent,fixedCopyTokens,projectFixedCopy} from "../src/shared/participant-fixed-copy";
import {fixedMatrixSource} from "../src/shared/participant-fixed-source";
import {readMatrixFile,serializeMatrixFile} from "../src/shared/matrix-document";
import {defaultMatrixPresentation} from "../src/shared/matrix-presentation";
import {normalizeDocument} from "../src/shared/work-items";
import {writePrivateDerivedHandoff} from "../src/shared/private-derived-handoff";
import {preparePrivateHandoffCreate} from "../src/backend/work-library/private-derived-handoff";
import {bindLibrary} from "../src/app/builder/work-session-headers";
import {privateHandoffSession,isPrivateDerivedExportTarget,type PrivateHandoffIO} from "../src/app/builder/studio/private-derived-handoff-client";
import {fixture} from "./m19-combination-gain-fixture";

const hash=(s:string)=>createHash("sha256").update(s).digest("hex"),A="synthetic-source-A",B="synthetic-receiver-B";
async function archive(){
  const people=[fixture.entrants.HA,fixture.entrants.HB].map(p=>readBenchmarkParticipant(p));
  const raw=readMatrixFile(JSON.stringify({kind:"matrix",title:"来源",description:"手工合成",source:"测试",referenceUrl:"#",
    measures:[{label:"耗时",unit:"ms",format:"number",better:"lower",scale:"linear",reversed:false}],
    rows:people.map((participant,i)=>({name:"同名",provider:"合成",group:"合成组",participant,values:[i?null:0]}))}));
  const doc=normalizeDocument("matrix",serializeMatrixFile({...raw,rowIds:["r0","r1"],columnIds:["ms"],presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]}}));
  const pin={library:A,id:"matrix-A",version:3,kind:"matrix" as const},data=fixedMatrixSource(readMatrixFile(doc),pin);
  const choice={anchorRowId:"r0",columnId:"ms",slot:0 as const,picks:[]},title="独立固定侧",h=hash(fixedCopyIntent(data,choice,title).input);
  const hashes=new Map(people.map(p=>{const k=benchmarkParticipantKey(p);return [k,hash(k)] as const;}));
  const draft=projectFixedCopy(data,choice,title,h,hashes),id=fixedCopyTokens(h).id;
  const initial={id,version:1,document:normalizeDocument("matrix",serializeMatrixFile(draft))};
  const current={id,version:2,document:normalizeDocument("matrix",serializeMatrixFile({...draft,spec:{...draft.spec,title:"待交付的编辑版"}}))};
  const value=await writePrivateDerivedHandoff({...pin,bodyJson:JSON.stringify({id:pin.id,kind:"matrix",document:doc})},initial,current,hash);
  return {value,pin,id,sum:hash(value)};
}
function adapters(){
  const writes=new Map<string,string>(),events:string[]=[];
  const io:PrivateHandoffIO={digest:async s=>hash(s),lock:async(_k,fn)=>fn(),marker:k=>writes.get(k)??null,
    mark:(k,n)=>{events.push("marker");writes.set(k,n);},nonce:()=>{events.push("nonce");return "a".repeat(32);},
    stage:async s=>{events.push("stage");return s;},fetch:async()=>{throw Error("no transport expected");}};
  return {io,writes,events};
}
test("source preview pins selected derivative/version and digest; accepts its exact archive only after explicit confirmation",async t=>{
  bindLibrary(A);t.after(()=>bindLibrary());const {id,pin,value,sum}=await archive(),{io,events}=adapters();
  const row={kind:"matrix" as const,id,version:4,title:"合成",trashed:false,updatedAt:"",lastOpened:null,count:2};
  assert.ok(isPrivateDerivedExportTarget(row));assert.equal(isPrivateDerivedExportTarget({...row,id:"handoff-"+sum}),false);
  let wrong=false;io.fetch=async(url,opt)=>{const data=JSON.parse(String(opt.body));events.push(url.slice(url.lastIndexOf("/")+1));assert.equal(new Headers(opt.headers).get("X-WildBench-Library"),A);
    assert.equal(data.head,4);assert.equal(data.version,2);
    if(url.endsWith("preview"))return Response.json({library:A,id,head:4,version:2,source:pin,bytes:Buffer.byteLength(value),archiveSha256:sum,privateScope:"合成"});
    assert.deepEqual(data,{head:4,version:2,archiveSha256:sum,confirmPrivate:true});return Response.json({library:wrong?B:A,id,version:2,archive:value});};
  const p=await privateHandoffSession(A,()=>true,io).preview(row,2);assert.deepEqual(events,["private-handoff-preview"]);
  assert.equal(await p.download(true),value);wrong=true;await assert.rejects(p.download(true));
  bindLibrary(B);bindLibrary(A);await assert.rejects(p.download(true),/改变/);
  assert.equal(events.filter(e=>e==="private-handoff-export").length,2);
});
test("a lost create ACK recovers by one exact joined GET; a fresh file selection reuses the same receipt without a second nonce, stage or create",async t=>{
  const {value,sum}=await archive(),{io,writes,events}=adapters();bindLibrary(B);t.after(()=>bindLibrary());
  let saved:unknown,target="",badRead=false;
  io.fetch=async(url,opt)=>{assert.equal(new Headers(opt.headers).get("X-WildBench-Library"),B);
    if(url.endsWith("/private-handoff/import")){events.push("POST");const req=JSON.parse(String(opt.body));assert.equal(req.archiveSha256,sum);assert.equal(req.confirmPrivate,true);
      const actual=preparePrivateHandoffCreate(req,B);target=actual.id;saved={id:target,body:actual.body,version:1};throw Error("lost ACK after commit");}
    events.push("GET");assert.ok(url.endsWith("/"+target));return Response.json(badRead?{id:"unrelated",version:1,body:{id:"unrelated"}}:saved);};
  const p=await privateHandoffSession(B,()=>true,io).inspect(value);assert.deepEqual(events,[]);assert.equal(p.info.source.library,A);assert.equal(p.info.current.version,2);assert.equal(p.pending(),false);
  const receipt=await p.confirm(true);assert.deepEqual(receipt,{id:target,version:1});assert.deepEqual(events,["nonce","stage","marker","POST","GET"]);
  assert.deepEqual([...writes],[["wildbench.private-derived-handoff.v1:"+B+":"+sum,"a".repeat(32)]]);
  const reopened=await privateHandoffSession(B,()=>true,io).inspect(value);assert.equal(reopened.pending(),true);assert.deepEqual(await reopened.recheck(),receipt);
  badRead=true;await assert.rejects(reopened.confirm(true),/不一致/);
  assert.deepEqual(events,["nonce","stage","marker","POST","GET","GET","GET"]);
});
test("stage and file preview bind the joined destination epoch; cancellation or A-B-A before dispatch sends no create and allocates no durable marker",async t=>{
  const {value}=await archive();t.after(()=>bindLibrary());
  for(const mode of ["aba","cancel"]){bindLibrary(B);const {io,writes,events}=adapters(),controller=new AbortController();
    io.stage=async(s,signal)=>{events.push("stage");if(mode==="aba"){bindLibrary(A);bindLibrary(B);}else controller.abort();
      assert.equal(signal.aborted,true);return s;};
    io.fetch=async()=>{throw new Error("unexpected HTTP");};
    const p=await privateHandoffSession(B,()=>true,io,controller.signal).inspect(value);
    await assert.rejects(p.confirm(true));assert.equal(writes.size,0);assert.deepEqual(events,["nonce","stage"]);
  }
});
test("explicit server rejection is distinguished from lost ACK without permitting a duplicate create",async t=>{
  const {value}=await archive();bindLibrary(B);t.after(()=>bindLibrary());
  for(const status of [413,422]){
    const {io,events}=adapters();
    io.fetch=async(url)=>{if(url.endsWith("/private-handoff/import")){events.push("POST");return Response.json({error:"INVALID"},{status});}
      events.push("GET");return Response.json({error:"NOT_FOUND"},{status:404});};
    const plan=await privateHandoffSession(B,()=>true,io).inspect(value);
    await assert.rejects(plan.confirm(true),/明确拒绝/);
    assert.deepEqual(events,["nonce","stage","marker","POST"]);
    assert.equal(plan.pending(),true);
    await assert.rejects(plan.confirm(true),/尚未确认/);
    assert.deepEqual(events,["nonce","stage","marker","POST","GET"]);
  }
});
