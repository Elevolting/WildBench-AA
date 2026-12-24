import assert from "node:assert/strict";
import { test } from "node:test";
import {createSavedWorkViews,savedViewOwnerKey,type ViewOwner} from "../src/app/builder/saved-work-view";
import {bindLibrary,joinedHeaders} from "../src/app/builder/work-session-headers";
import {framedNativeWorkCanvas,workCanvasPhase,workDirectoryConfirmsChart,workNativeCanvasOwner} from "../src/app/builder/studio/work-native-chart-canvas-owner";
import {framePresets} from "../src/shared/figure-frame";
import {readChartSpec} from "../src/shared/charts/chart-spec";

const L="isolated-A",W="work-9",V=3, row={id:W,version:V,kind:"chart" as const,trashed:false};
const base={title:"合成",description:"合成示例",source:"合成",referenceUrl:"#"}, m={label:"质量",format:"number",scale:"linear",better:"higher",reversed:false};
const frame=framePresets[0].frame;
const identity={id:"row-A",name:"甲",provider:"合成"};
const charts=[
  {kind:"histogram",edges:[0,2],measure:m,rows:[{...identity,value:1}]},{kind:"bullet",measure:m,bands:[{low:0,high:2,label:"界"}],rows:[{...identity,actual:1,target:2}]},
  {kind:"area-bubble",x:m,y:m,measure:m,rows:[{...identity,x:1,y:2,area:3}]},{kind:"band-line",x:m,measure:m,rows:[{...identity,x:1,low:0,value:1,high:2}]},
].map(raw=>readChartSpec(JSON.stringify({...base,...raw})));
function store(){
  const map=new Map<string,string>();let writes=0;
  const storage={getItem:(key:string)=>map.get(key)??null,setItem:(key:string,val:string)=>{map.set(key,val);writes++;}};
  return {open:()=>createSavedWorkViews(()=>storage),writes:()=>writes};
}
test("only four existing native chart documents with authored paper; no unframed, table-only, old or absent chart",()=>{
  for(const c of charts){
    assert.ok(framedNativeWorkCanvas(c,frame));
    assert.equal(framedNativeWorkCanvas(c,undefined),false);
    assert.equal(framedNativeWorkCanvas(c,{...frame,tableOnly:true}),false);
  }
  const old=readChartSpec(JSON.stringify({...base,kind:"line",x:m,y:m,points:[{name:"甲",provider:"合成",series:"甲",x:0,y:1}]}));
  assert.equal(framedNativeWorkCanvas(old,frame),false);assert.equal(framedNativeWorkCanvas(undefined,frame),false);
});
test("directory belongs to original library, exact current live row and exact positive version; no write on any failed guard",()=>{
  const f=store(),prefs=f.open(),canvas={mode:1.25,left:0,top:0};
  for(const confirm of [
    workDirectoryConfirmsChart("B",L,[row],W,V),workDirectoryConfirmsChart("",L,[row],W,V),workDirectoryConfirmsChart(L,L,[],W,V),
    workDirectoryConfirmsChart(L,L,[{...row,version:V-1}],W,V),workDirectoryConfirmsChart(L,L,[{...row,trashed:true}],W,V),
    workDirectoryConfirmsChart(L,L,[{...row,kind:"asset"}],W,V),workDirectoryConfirmsChart(L,L,[{...row,id:"same-name-other-id"}],W,V),
  ]){
    assert.equal(confirm,false);const o=workNativeCanvasOwner(L,L,confirm,W,W,V,true,false);
    assert.equal(savedViewOwnerKey(o),undefined);assert.equal(prefs.recordUserChange(o,{canvas}),false);
  }
  const dir=workDirectoryConfirmsChart(L,L,[row],W,V);assert.equal(dir,true);
  for(const o of [workNativeCanvasOwner(L,L,dir,W,"wrong-body",V,true,false),workNativeCanvasOwner(L,undefined,dir,W,W,V,true,false),
    workNativeCanvasOwner(L,"B",dir,W,W,V,true,false),workNativeCanvasOwner(L,L,dir,W,W,V,false,false),
    ...[0,-1,1.5,NaN,Number.MAX_SAFE_INTEGER+1].map(v=>workNativeCanvasOwner(L,L,dir,W,W,v,true,false))]){
    assert.equal(savedViewOwnerKey(o),undefined);assert.equal(prefs.recordUserChange(o,{canvas}),false);
  }
  assert.equal(f.writes(),0);
});
test("transient busy may wait for an owner, but cannot authorize; dirty/pending-copy/locked/invalid cannot even ask to wait",()=>{
  const f=store();const p=workCanvasPhase(true,true,false,false,false,false);
  assert.deepEqual(p,{blocked:true,pending:true});
  for(const status of [p,...[0,1,2,3].map(k=>workCanvasPhase(true,false,k===0,k===1,k===2,k===3))]){
    if(status!==p)assert.equal(status.pending,false);
    const o=workNativeCanvasOwner(L,L,true,W,W,V,true,status.blocked);
    assert.equal(savedViewOwnerKey(o),undefined);assert.equal(f.open().recordUserChange(o,{panel:"visual"}),false);
  }
  for(let k=0;k<4;k++)assert.equal(workCanvasPhase(true,true,k===0,k===1,k===2,k===3).pending,false);
  const ok=workCanvasPhase(true,false,false,false,false,false);
  assert.deepEqual(ok,{blocked:false,pending:false});assert.equal(f.writes(),0);
});
test("cold work-center and gallery views on identical library/id stay separate, prior read/SSR needs no window",()=>{
  const original=joinedHeaders()["X-WildBench-Library"];const f=store();
  try {
    bindLibrary(undefined);
    assert.equal(workNativeCanvasOwner(L,joinedHeaders()["X-WildBench-Library"],true,W,W,V,true,false),undefined);
    bindLibrary(L);const o=workNativeCanvasOwner(L,joinedHeaders()["X-WildBench-Library"],true,W,W,V,true,false);assert.ok(o);
    const gallery:ViewOwner={...o,editor:"gallery-chart"};
    assert.equal(savedViewOwnerKey(o),JSON.stringify(["work-chart",L,W]));
    assert.notEqual(savedViewOwnerKey(o),savedViewOwnerKey(gallery));const v=f.open();
    assert.equal(v.read(o),undefined);assert.equal(f.writes(),0);
    assert.ok(v.recordUserChange(gallery,{canvas:{mode:"window",left:0,top:0},panel:"json"}));
    assert.ok(v.recordUserChange(o,{canvas:{mode:.54,left:12,top:8}}));
    const cold=f.open();assert.deepEqual(cold.read(o),{canvas:{mode:.54,left:12,top:8}});
    assert.deepEqual(cold.read(gallery),{canvas:{mode:"window",left:0,top:0},panel:"json"});
    bindLibrary("B");assert.equal(workNativeCanvasOwner(L,joinedHeaders()["X-WildBench-Library"],true,W,W,V,true,false),undefined);
    assert.equal(f.writes(),2);
  }finally{bindLibrary(original);}
});
