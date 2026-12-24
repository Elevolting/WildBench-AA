import { test } from "node:test";
import assert from "node:assert/strict";
import { pngDimensions, clippingWarnings } from "../src/app/builder/chart-library/png-preflight";

// Complete compressed, solid-color PNGs with independently generated CRCs;
// one RGB landscape image and one semitransparent RGBA portrait image.
const rgb="iVBORw0KGgoAAAANSUhEUgAAAA8AAAAKCAIAAADkeZOuAAAAFElEQVR4nGNocjhLPGIYVT2IVQMA7ZXpy7PX+t0AAAAASUVORK5CYII=";
const rgba="iVBORw0KGgoAAAANSUhEUgAAAAkAAAAQCAYAAADESFVDAAAAFklEQVR4nGNocjjbQAgzjCoaVUScIgCx4iiAIyciSgAAAABJRU5ErkJggg==";
const bytes=(base64:string)=>new Uint8Array(Buffer.from(base64,"base64"));
test("preflight reports physical PNG pixels and reduced W:H for both authored and alpha images",async()=>{
  assert.deepEqual(await pngDimensions(new Blob([bytes(rgb)])),{width:15,height:10,ratio:"3:2"});
  assert.deepEqual(await pngDimensions(new Blob([bytes(rgba)])),{width:9,height:16,ratio:"9:16"});
});
test("preflight refuses absent IHDR, a different first chunk, zero edges or a truncated header",async()=>{
  const data=bytes(rgb);
  for(const replace of [[0,0],[11,12],[12,0],[19,0],[23,0]]) {
    const raw=data.slice();raw[replace[0]]=replace[1];await assert.rejects(()=>pngDimensions(new Blob([raw])));
  }
  await assert.rejects(()=>pngDimensions(new Blob([data.slice(0,23)])));
});
test("risk hints skip hidden tools, expanded scroll viewports and a one-pixel rounding difference",()=>{
  type Box={textContent:string;clientWidth:number;clientHeight:number;scrollWidth:number;scrollHeight:number;
    closest:(s:string)=>boolean;tagName:string;style:{overflowX:string;overflowY:string}};
  const box=(name:string,overflowX:string,extra:number,exclude=false):Box=>({
    textContent:name,clientWidth:10,clientHeight:10,scrollWidth:10+extra,scrollHeight:10,
    closest:()=>exclude,tagName:"TH",style:{overflowX,overflowY:"visible"}});
  const nodes=[box("标题截断","hidden",6),box("安全滚动","auto",8),box("微小误差","hidden",1),box("不印控制","clip",18,true),box("将被裁切","clip",5)];
  const old=Object.getOwnPropertyDescriptor(globalThis,"getComputedStyle");
  Object.defineProperty(globalThis,"getComputedStyle",{configurable:true,value:(el:Box)=>el.style});
  try {assert.deepEqual(clippingWarnings({querySelectorAll:()=>nodes} as unknown as HTMLElement),["标题截断","将被裁切"]);}
  finally {if(old)Object.defineProperty(globalThis,"getComputedStyle",old);else Reflect.deleteProperty(globalThis,"getComputedStyle");}
});
