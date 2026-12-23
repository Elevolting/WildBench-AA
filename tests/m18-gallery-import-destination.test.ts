import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {test} from "node:test";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import {bindLibrary,joinedHeaders,pinWorkDestination} from "../src/app/builder/work-session-headers";
import {joinedCharts} from "../src/app/builder/chart-library/joined-charts";
import {histogramExample} from "../src/app/builder/chart-library/histogram-example";
import {readChartDocument,serializeChartDocument,defaultChartAppearance} from "../src/shared/charts/chart-document";
import {workClient} from "../src/app/builder/studio/work-client";
import type {Item} from "../src/shared/work-items";

const text=serializeChartDocument({spec:histogramExample.spec,appearance:defaultChartAppearance});
const destination=()=>joinedHeaders()["X-WildBench-Library"];
function loadFileHandler(scope:Record<string,unknown>){
  const path=resolve("src/app/builder/chart-library/chart-library.tsx");
  const tree=ts.createSourceFile(path,readFileSync(path,"utf8"),ts.ScriptTarget.ES2022,true,ts.ScriptKind.TSX);
  let fn:ts.FunctionDeclaration|undefined;
  function visit(n:ts.Node){if(ts.isFunctionDeclaration(n)&&n.name?.text==="loadFile"){assert.ok(!fn);fn=n;}ts.forEachChild(n,visit);}
  visit(tree);assert.ok(fn);
  const code=ts.transpileModule("("+fn.getText(tree)+")",{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
  return runInNewContext(code,scope,{timeout:1000,contextCodeGeneration:{strings:false,wasm:false}}) as (e:{currentTarget:{value:string;files:File[]}})=>Promise<void>;
}
test("reading a portable chart file is tied to its original joined or browser-only destination",async t=>{
  t.after(()=>bindLibrary());
  async function read(initial:string|undefined, moves:(string|undefined)[],mode:"good"|"error"|"dirty"|"large"|"superseded"="good"){
    bindLibrary(initial);
    const f=new File([text],"合成输入.json"),errors:string[]=[],saved:(string|undefined)[]=[];
    const raw=f.text.bind(f);let settle!:()=>void;const held=new Promise<void>(ok=>{settle=ok;});
    let parsed=0,checks=0,ids=0,edits=0,urls=0,reads=0;const latestImport={current:0};
    Object.defineProperty(f,"text",{value:async()=>{reads++;await held;if(mode==="error")throw Error("合成失败");return raw();}});
    if(mode==="large")Object.defineProperty(f,"size",{value:2*1024*1024+1});
    const input={value:"selected",files:[f]};
    const intent=loadFileHandler({library:initial?{identity:{id:initial}}:undefined,pinWorkDestination,latestImport,
      preventDraftReplacement:()=>++checks>1&&mode==="dirty",readChartDocument:(s:string)=>{parsed++;return readChartDocument(s);},
      newChartId:()=>{ids++;return "only-new-id";},save:()=>saved.push(destination()),setEditor:()=>edits++,setError:(s:string)=>errors.push(s),
      window:{location:{pathname:"/charts",search:""},history:{replaceState:()=>urls++}},
    })({currentTarget:input});
    for(const move of moves)bindLibrary(move);if(mode==="superseded")latestImport.current++;settle();await intent;
    assert.equal(input.value,"");return {parsed,ids,edits,urls,reads,saved,errors};
  }
  for(const [start,moves] of [["A",["B"]],["A",["B","A"]],[undefined,["A",undefined]],["A",[undefined]],[undefined,["A"]]] as const){
    for(const mode of ["good","error"] as const){
      const a=await read(start,[...moves],mode);
      assert.deepEqual(a,{parsed:0,ids:0,edits:0,urls:0,reads:1,saved:[],errors:[]});
    }
  }
  for(const start of ["A",undefined])assert.deepEqual(await read(start,[]),{parsed:1,ids:1,edits:1,urls:1,reads:1,saved:[start],errors:[""]});
  assert.equal((await read("A",[],"dirty")).saved.length,0);
  assert.equal((await read("A",[],"superseded")).parsed,0);
  const tooBig=await read("A",[],"large");assert.equal(tooBig.reads,0);assert.match(tooBig.errors[0],/2 MB/);
  assert.match((await read("A",[],"error")).errors[0],/合成输入\.json/);
});

test("an ordinary chart save revokes unsent work on binding changes without redirecting or repeating a sent request",async t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,"window");
  Object.defineProperty(globalThis,"window",{configurable:true,value:Object.assign(new EventTarget(),{location:{href:"https://example.invalid/charts",pathname:"/charts",search:""},history:{replaceState(){}}})});
  t.after(()=>{bindLibrary();if(previous)Object.defineProperty(globalThis,"window",previous);else Reflect.deleteProperty(globalThis,"window");});
  const oldStorage=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{length:0,getItem:()=>null}});
  t.after(()=>{if(oldStorage)Object.defineProperty(globalThis,"localStorage",oldStorage);else Reflect.deleteProperty(globalThis,"localStorage");});
  let sent:string[]=[],finish:Promise<void>=Promise.resolve();
  t.mock.method(workClient,"save",async(base:Item,document:string)=>{
    sent.push(destination());await finish;return {...base,version:base.version+1,body:{...base.body,document}};
  });
  t.mock.method(globalThis,"fetch",()=>{throw Error("no HTTP permitted in this test");});
  async function probe(moves:(string|undefined)[],afterDispatch=false){
    bindLibrary("A");sent=[];let release!:()=>void;finish=new Promise<void>(ok=>{release=ok;});
    const model=joinedCharts(()=>{},()=>{}),doc=readChartDocument(text);
    model.save({...doc,id:"custom-synthetic",source:"合成输入.json",needsDownload:false});
    const done=model.pending();if(afterDispatch)await Promise.resolve();
    for(const move of moves)bindLibrary(move);release();await Promise.all(done);
    return {sent:[...sent],status:model.read().status};
  }
  for(const moves of [["B"],["B","A"],[undefined]])assert.deepEqual(await probe(moves),{sent:[],status:"conflict"});
  assert.deepEqual(await probe([]),{sent:["A"],status:"saved"});
  const after=await probe(["B"],true);assert.deepEqual(after,{sent:["A"],status:"conflict"});
});
