import test from "node:test";
import { runLocalChartBatch, type LocalChartBatchJob } from "../src/shared/local-chart-batch";
import assert from "node:assert/strict";
import { applyChartPaperSettings, captureChartPaperSettings } from "../src/app/builder/chart-library/chart-paper";
import { BatchWindowChanged, sameBatchWindow, watchBatchWindow } from "../src/app/builder/studio/local-chart-batch-paper";

function setup() {
  const values=new Map([["--heading-face","Original Serif"],["--body-face","Original Sans"],["--font-victor-serif","Base Serif"],
    ["--font-suisse-intl","Base Sans"],["-webkit-font-smoothing","antialiased"]]);
  const doc=Object.assign(new EventTarget(),{documentElement:{dataset:{chartFont:"aa"}}});
  const dpi=new EventTarget(),view=Object.assign(new EventTarget(),{innerWidth:1072,innerHeight:900,devicePixelRatio:1,
    document:doc,matchMedia:()=>dpi,getComputedStyle:()=>({fontFamily:"Original Sans",getPropertyValue:(k:string)=>values.get(k)??""})});
  const scope={isConnected:true,ownerDocument:doc} as unknown as HTMLElement,win=view as unknown as Window;
  return {values,doc,dpi,view,scope,win};
}
test("offscreen inheritable fonts are taken once from the matching workspace; new chart preferences don't rewrite the frozen owner",()=>{
  const s=setup(),p=captureChartPaperSettings([s.scope],s.win);
  s.values.set("--heading-face","Later Serif");s.values.set("--font-suisse-intl","Later Sans");s.doc.documentElement.dataset.chartFont="sans";
  const entries=new Map<string,string>(),host={style:{setProperty:(k:string,v:string)=>entries.set(k,v)}} as unknown as HTMLElement;
  applyChartPaperSettings(host,p);
  assert.deepEqual(Object.fromEntries(entries),{"--heading-face":"Original Serif","--body-face":"Original Sans","--font-victor-serif":"Base Serif",
    "--font-suisse-intl":"Base Sans","font-family":"Original Sans","-webkit-font-smoothing":"antialiased"});
  assert.equal(p.preset,"aa");assert.ok(Object.isFrozen(p));assert.equal(captureChartPaperSettings([s.scope],s.win).preset,"sans");
  assert.throws(()=>captureChartPaperSettings([],s.win));assert.throws(()=>captureChartPaperSettings([s.scope,s.scope],s.win));
  s.values.delete("--body-face");assert.throws(()=>captureChartPaperSettings([s.scope],s.win),/未固定/);
});
test("viewport A→B→A during rendering cancels that attempt; same-size explicit retry can run; cleanup does not affect a finished attempt",()=>{
  const s=setup(),p=captureChartPaperSettings([s.scope],s.win),first=new AbortController(),a=watchBatchWindow(p,s.win,first);
  s.view.innerWidth=1440;s.view.dispatchEvent(new Event("resize"));s.view.innerWidth=1072;
  assert.equal(a.check(),false);assert.ok(first.signal.reason instanceof BatchWindowChanged);assert.ok(sameBatchWindow(p,s.win));a.release();
  const next=new AbortController(),b=watchBatchWindow(p,s.win,next);assert.ok(b.check());
  s.doc.documentElement.dataset.chartFont="editorial";s.doc.dispatchEvent(new Event("visibilitychange"));assert.ok(b.check());
  b.release();s.view.dispatchEvent(new Event("resize"));assert.equal(next.signal.aborted,false);
  const zoom=new AbortController(),c=watchBatchWindow(p,s.win,zoom);s.view.devicePixelRatio=2;s.dpi.dispatchEvent(new Event("change"));assert.equal(c.check(),false);c.release();
  const stale=new AbortController();assert.equal(watchBatchWindow(p,s.win,stale).check(),false);assert.match(stale.signal.reason.message,/此前成功/);
});
test("the ordinary queue retains its completed artifact and rejects the in-flight late PNG on a viewport change",async()=>{
  const s=setup(),paper=captureChartPaperSettings([s.scope],s.win),owner=new AbortController(),g=watchBatchWindow(paper,s.win,owner);
  const jobs:LocalChartBatchJob[]=["a","b"].map((id,i)=>({ordinal:i+1,work:{kind:"chart",id,title:"同名",version:2},attempts:0,status:"queued"}));
  const bytes=new Uint8Array(24);bytes.set([137,80,78,71,13,10,26,10]);const image=new Blob([bytes],{type:"image/png"});
  const seen:string[]=[];const stopped=await runLocalChartBatch(jobs,{active:g.check,signal:owner.signal,update:()=>{},async render(w){
    seen.push(w.id);if(w.id==="b"){s.view.innerWidth=1440;s.view.dispatchEvent(new Event("resize"));s.view.innerWidth=1072;}return image;
  }});g.release();
  assert.deepEqual(seen,["a","b"]);assert.deepEqual(stopped.map(j=>[j.status,j.attempts]),[["success",1],["cancelled",1]]);assert.equal(stopped[1].result,undefined);
  const first=stopped[0].result,next=new AbortController(),b=watchBatchWindow(paper,s.win,next);
  const done=await runLocalChartBatch(stopped,{active:b.check,signal:next.signal,update:()=>{},onlyOrdinal:2,render:async w=>{seen.push(w.id);return image}});b.release();
  assert.deepEqual(seen,["a","b","b"]);assert.equal(done[0].result,first);assert.deepEqual(done.map(j=>[j.status,j.attempts]),[["success",1],["success",2]]);
});
