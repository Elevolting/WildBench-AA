import assert from "node:assert/strict";
import {test,type TestContext} from "node:test";
import {bindLibrary,joinedHeaders} from "../src/app/builder/work-session-headers";
import {joinedCharts} from "../src/app/builder/chart-library/joined-charts";
import {histogramExample} from "../src/app/builder/chart-library/histogram-example";
import {defaultChartAppearance,serializeChartDocument} from "../src/shared/charts/chart-document";
import {workClient} from "../src/app/builder/studio/work-client";
import type {LibraryCard} from "../src/app/builder/chart-library/chart-library-session";
import type {Item} from "../src/shared/work-items";

const A="synthetic-library-a", B="synthetic-library-b", id="synthetic-saved-hist";
function fixture(t:TestContext){
  const memory=new Map<string,string>(), writes:string[]=[],requests:string[]=[];
  let markerWrites=0,switchedAfterSend=false,saved:Item|undefined,lockSeen=()=>{},release=()=>{},wait=Promise.resolve();
  function install(name:string,value:unknown){
    const prior=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,value});
    t.after(()=>{if(prior)Object.defineProperty(globalThis,name,prior);else Reflect.deleteProperty(globalThis,name);});
  }
  install("window",Object.assign(new EventTarget(),{location:{href:"https://example.invalid/charts",pathname:"/charts",search:""},history:{replaceState(){}}}));
  install("localStorage",{get length(){return memory.size;},key:(i:number)=>[...memory.keys()][i]??null,
    getItem:(k:string)=>memory.get(k)??null,setItem:(k:string,v:string)=>{memory.set(k,v);markerWrites++;},removeItem:(k:string)=>{memory.delete(k);}});
  install("navigator",{locks:{request:async(name:string,opts:{ifAvailable:boolean},callback:(lock:{name:string})=>unknown)=>{
    assert.equal(opts.ifAvailable,true);lockSeen();await wait;return callback({name});
  }}});
  bindLibrary(A);t.after(()=>bindLibrary());
  const item:Item={id,version:2,body:{id,kind:"chart",document:serializeChartDocument({spec:histogramExample.spec,appearance:defaultChartAppearance})}};
  t.mock.method(workClient,"read",async(key:string)=>{assert.equal(key,id);return item;});
  t.mock.method(workClient,"save",async(base:Item,document:string)=>{
    const owner=joinedHeaders()["X-WildBench-Library"];assert.equal(owner,A);assert.equal(base.version,0);assert.notEqual(base.id,id);
    writes.push(base.id);saved={...base,version:1,body:{...base.body,document}};
    if(switchedAfterSend){bindLibrary(B);throw Error("synthetic lost response");}
    return saved;
  });
  t.mock.method(globalThis,"fetch",async(url:string,opts?:RequestInit)=>{
    assert.equal(opts?.method??"GET","GET");assert.equal(new Headers(opts?.headers).get("X-WildBench-Library"),A);
    const u=String(url),dir="/api/v1/work-items";requests.push(u);
    if(u===dir)return Response.json({items:[{id,title:"合成直方",version:2,kind:"chart",trashed:false}]});
    assert.ok(saved);if(u===dir+"/"+saved.id+"/receipt")return Response.json({version:1,acceptedVersion:1});
    assert.equal(u,dir+"/"+saved.id);return Response.json(saved);
  });
  let visible:LibraryCard|undefined;
  const store=joinedCharts(c=>{visible=c;},()=>{});
  return {store,writes,requests,memory,get markerWrites(){return markerWrites;},
    open:async()=>{store.refresh(id);await Promise.all(store.pending());assert.equal(store.read().base?.id,id);assert.equal(store.read().status,"saved");},
    hold(){const seen=new Promise<void>(ok=>{lockSeen=ok;});wait=new Promise<void>(ok=>{release=ok;});return seen;},
    resume(){release();},fork(){assert.ok(visible);store.save(visible,true);return Promise.all(store.pending());},loseAfterSend(){switchedAfterSend=true;}};
}
test("a fresh saved native copy cannot establish its first marker after leaving and rejoining the library",async t=>{
  const x=fixture(t);await x.open();const seen=x.hold(),done=x.fork();await seen;
  bindLibrary(B);bindLibrary(A);x.resume();await done;
  assert.equal(x.store.read().status,"conflict");assert.equal(x.markerWrites,0);assert.equal(x.memory.size,0);assert.deepEqual(x.writes,[]);
  await x.fork();assert.equal(x.markerWrites,1);assert.equal(x.writes.length,1);assert.equal(x.store.read().base?.id,x.writes[0]);assert.equal(x.memory.size,0);
});
test("a dispatched native copy keeps its marker; checking its existing receipt does not resend",async t=>{
  const x=fixture(t);await x.open();x.loseAfterSend();await x.fork();
  assert.equal(x.markerWrites,1);assert.equal(x.writes.length,1);assert.equal(x.memory.size,1);
  const state=x.store.read(),prior=state.copies?.files.find(f=>f.operationId===state.copying?.operationId);
  assert.ok(prior);assert.equal(prior.id,x.writes[0]);
  bindLibrary(A);const start=x.requests.length;x.store.checkCopy(prior);await Promise.all(x.store.pending());
  assert.deepEqual(x.requests.slice(start),["/api/v1/work-items/"+prior.id,"/api/v1/work-items/"+prior.id+"/receipt"]);
  assert.equal(x.memory.size,0);assert.equal(x.markerWrites,1);assert.equal(x.writes.length,1);assert.equal(x.store.read().base?.id,prior.id);
});
