import assert from "node:assert/strict";
import {test} from "node:test";
import {apiPrefix} from "../src/shared/import-api";
import {itemsRoute} from "../src/shared/work-items";
import {bindLibrary} from "../src/app/builder/work-session-headers";
import {PreflightHeadError,withSavedPreflight} from "../src/app/builder/chart-library/preflight-saved-work";

test("preflight reads only ordinary active heads before and after actual preparation; a changed revision, recycled work or unavailable head cannot expose an image",async()=>{
  const lib="synth-pf",id="synth-card",base={id,version:7,body:{kind:"chart" as const,id,document:"not needed"}},original=globalThis.fetch;
  try{for(const mode of ["ok","before","during","trash","offline","ABA","close","dirty","new","template","protected-box","protected-interval","pending-style","mismatched"]){
    const registered=mode!=="template",prepared:number[]=[],received:(number|undefined)[]=[],calls:string[]=[];
    let held=true,current=mode==="before"?8:7,trash=false;
    const controller=new AbortController();bindLibrary(registered?lib:undefined);
    globalThis.fetch=async(url,init)=>{
      assert.equal(String(url),apiPrefix+itemsRoute);assert.equal(init?.method??"GET","GET");
      assert.equal(new Headers(init?.headers).get("X-WildBench-Library"),lib);
      assert.ok(init?.signal instanceof AbortSignal);assert.equal(init?.body,undefined);calls.push("directory");
      return mode==="offline"?Response.json({error:"temporarily unavailable"},{status:503}):
        Response.json({items:[{id,version:current,trashed:trash,kind:"chart"}]});
    };
    const input={id,library:registered?lib:undefined,pendingStyle:mode==="pending-style",work:registered?{
      base:{...base,id:mode==="mismatched"?"different":id,version:mode==="new"?0:7},dirty:mode==="dirty"}:undefined};
    const run=withSavedPreflight(input,controller,()=>held,async signal=>{
      assert.equal(signal,controller.signal);prepared.push(1);
      if(mode==="during")current=8;if(mode==="trash")trash=true;
      if(mode==="ABA"){bindLibrary("another");bindLibrary(lib);}
      if(mode==="close"){held=false;controller.abort();}
      return "PNG";
    },(value,v)=>{assert.equal(value,"PNG");received.push(v);});
    if(["ok","protected-box","protected-interval"].includes(mode)){await run;assert.deepEqual([calls.length,prepared.length,received],[2,1,[7]]);}
    else if(["dirty","new","template","pending-style"].includes(mode)){await run;assert.deepEqual([calls.length,prepared.length,received],[0,1,[undefined]]);}
    else{
      if(mode==="ABA"||mode==="close")await assert.rejects(run);
      else await assert.rejects(run,mode==="before"||mode==="during"?/预览是 v7，工作库是 v8/:/工作库|作品/);
      assert.deepEqual(received,[]);
      assert.equal(calls.length,mode==="mismatched"?0:mode==="during"||mode==="trash"?2:1,mode);
      assert.equal(prepared.length,["during","trash","ABA","close"].includes(mode)?1:0,mode);
    }
  }}finally{globalThis.fetch=original;bindLibrary();}
});
test("closing while the ordinary preflight head GET is waiting aborts its actual fetch and never starts a second read or produces a URL",async()=>{
  const lib="scope-preflight",id="scope-card",original=globalThis.fetch,ctl=new AbortController();
  let capture=false,delivered=false,reads=0;let reached!:()=>void;
  const started=new Promise<void>(r=>{reached=r;});bindLibrary(lib);
  try{
    globalThis.fetch=(_url,init)=>new Promise<Response>((_resolve,reject)=>{
      reads++;const signal=init?.signal;assert.ok(signal);signal.addEventListener("abort",()=>reject(signal.reason),{once:true});reached();
    });
    const run=withSavedPreflight({library:lib,id,work:{dirty:false,base:{version:7,id,body:{id,kind:"chart",document:""}}}},
      ctl,()=>true,async()=>{capture=true;return 1;},()=>{delivered=true;});
    await started;ctl.abort(new Error("closed"));await assert.rejects(run,/closed/);
    assert.deepEqual([reads,capture,delivered],[1,false,false]);
  }finally{globalThis.fetch=original;bindLibrary();}
});
test("the real outer head deadline before and after rendering gives a refresh error; an identically worded raster error remains a raster error",async()=>{
  const lib="opaque-head-pf",id="opaque-card",work={dirty:false,base:{version:7,id,body:{kind:"chart" as const,id,document:""}}};
  const savedFetch=globalThis.fetch,clockDescriptor=Object.getOwnPropertyDescriptor(performance,"now");
  bindLibrary(lib);
  try{for(const which of ["before","after","raster"]){
    let ms=1000,calls=0,draws=0,deliveries=0;
    Object.defineProperty(performance,"now",{configurable:true,value:()=>ms});
    globalThis.fetch=async(url,init)=>{
      assert.equal(String(url),apiPrefix+itemsRoute);assert.equal(init?.method??"GET","GET");calls++;
      if((which==="before"&&calls===1)||(which==="after"&&calls===2))ms+=9001;
      return Response.json({items:[{id,version:7,trashed:false,kind:"chart"}]});
    };
    const raster=new Error("PNG 交付前版本核对超时");
    const run=withSavedPreflight({library:lib,id,work},new AbortController(),()=>true,async()=>{
      draws++;if(which==="raster")throw raster;return "png";
    },()=>{deliveries++;});
    await assert.rejects(run,(e:unknown)=>which==="raster"?e===raster&&!(e instanceof PreflightHeadError):
      e instanceof PreflightHeadError && e.message.includes(which==="before"?"成图前版本核对超时":"交付前版本核对超时"));
    assert.deepEqual([calls,draws,deliveries],which==="before"?[1,0,0]:which==="after"?[2,1,0]:[1,1,0]);
  }}finally{
    if(clockDescriptor)Object.defineProperty(performance,"now",clockDescriptor);else Reflect.deleteProperty(performance,"now");
    globalThis.fetch=savedFetch;bindLibrary();
  }
});
