// Offline platform-adapter tests driving the actual exportChartPng and copyChartPng entrypoints.
// No browser, library, network, service or files written. Deliberately NOT pixel/E2E approval.
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import z from "node:zlib";
import ts from "typescript";

const root=path.resolve("src/app/builder/chart-library");
const source=name=>global.__pngCandidate?.[name]??fs.readFileSync(path.join(root,name),"utf8");
function pending(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function until(check){for(let i=0;i<150;i++){if(check())return;await tick()}throw Error("target phase not reached")}
const compiled=new Map();
function platform(mode,opts={}){
 const t={mode,fontsScans:0,svg:0,frames:0,stage:[],anchors:[],url:[],revoked:[],images:[],canvases:[],encoded:[],reads:[],clipboard:[],timer:new Map(),n:0,later:pending(),body:pending()};
 // Simulated native encoder emits known byte sequence; do not infer visual fidelity.
 const sent=new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAFwAAAAsCAYAAADozd+ZAAAAkklEQVR4nO3UMRHDQBAEwftnYSBKDd6pgAiGxaIVaBrB1gS7Pt/zP2H20wPeZs/MXL9jPT3kLfbMTLfidClYwbGCYwXHCo4VHCs4VnCs4FjBsYJjBccKjhUcKzhWcKzgWMGxgmMFxwqOFRwrOFZwrOBYwbGCYwXHCo4VHCs4VnCs4FjBsYJjBccKjhUcKzhWcOwGNvQGeV1A+bAAAAAASUVORK5CYII=","base64")],{type:"image/png"});
 const raf=new Map(),timeout=(fn,ms)=>{const id=++t.n;t.timer.set(id,{fn,ms});return id;},clear=id=>t.timer.delete(id);
 const fire=ms=>{const matches=[...t.timer.values()].filter(a=>a.ms===ms);assert.equal(matches.length,1);matches[0].fn()};
 const style=()=>({getPropertyValue:()=>"",setProperty(){},removeProperty(){},getPropertyPriority(){return ""}});
 class El{constructor(tag="article"){this.tag=tag;this.dataset={};this.style=style();this.attrs=new Map();this.children=[];this.scrollWidth=23;this.scrollHeight=11;this.clientWidth=23;this.clientHeight=11;this.isConnected=true;this.textContent="";this.baseURI="http://example.invalid/"}
  hasAttribute(n){return this.attrs.has(n)}getAttribute(n){return this.attrs.get(n)??null}setAttribute(n,v){this.attrs.set(n,v)}removeAttribute(n){this.attrs.delete(n);if(n==="src")this.src=""}matches(){return false}closest(){return null}contains(){return false}querySelector(q){if(this.clone&&opts.replaced&&q.includes("iframe"))return this;return null}getAnimations(){return opts.moving?[{playState:"running"}]:[]}
  querySelectorAll(q){return q==="*"||q==="img, svg image"?this.children:[]}appendChild(x){x.parentElement=this;this.children.push(x);return x}remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(x=>x!==this);this.parentElement=null}
 }
 class Img extends El{constructor(){super("img");t.images.push(this)}decode(){return t.mode==="decode"?(t.decodeHit=true,t.later.promise):Promise.resolve()}}
 function samplePixels(w,h){
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w,0);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=6;
  const raw=Buffer.alloc((w*4+1)*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(w*4+1)*y+1+4*x;raw.set([x%251,y%251,173,255],i);}
  const chunk=(type,data)=>{const tag=Buffer.concat([Buffer.from(type),data]),n=Buffer.alloc(4),crc=Buffer.alloc(4);n.writeUInt32BE(data.length);crc.writeUInt32BE(z.crc32(tag));return Buffer.concat([n,tag,crc]);};
  return new Blob([Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",ihdr),chunk("IDAT",z.deflateSync(raw)),chunk("IEND",Buffer.alloc(0))])],{type:"image/png"});
 }
 class Canvas extends El{getContext(){return {fillRect(){},drawImage(){}}}toBlob(cb,mime){t.encoded.push([this.width,this.height,mime]);if(t.mode==="canvas"){t.cb=cb}else cb(t.mode==="pinned-settings"?samplePixels(this.width,this.height):sent)}}
 const bodyEl=new El("body"),card=bodyEl.appendChild(new El());
 if(opts.native)card.dataset.chartKind="bullet";
 if(mode==="fetch"){const i=card.appendChild(new Img());i.currentSrc="http://example.invalid/picture-selected.png";i.setAttribute("src","unused-fallback.png")}
 const doc={visibilityState:"visible",documentElement:{dataset:{pngQuality:"4",pngAspect:"original"}},styleSheets:[],fonts:{status:opts.coldFonts?"loading":"loaded",ready:Promise.resolve()},createTreeWalker(){t.fontsScans++;return {nextNode:()=>null}},
  createElement(tag){if(tag==="template")return {content:{ownerDocument:{importNode(node){const c=new El();c.clone=true;if(t.mode==="pinned-settings"||opts.native)c.dataset={...node.dataset};node.children.forEach(()=>c.appendChild(new Img()));return c}}}};
   if(tag==="canvas"){const c=new Canvas();t.canvases.push(c);return c}
   if(tag==="a"){const a=new El("a");a.click=()=>t.anchors.push([a.download,a.href]);return a}
   const v=new El(tag);if(tag==="div")t.stage.push(v);return v}};
 const u=class extends URL{static createObjectURL(blob){t.url.push(blob);return "blob:synthetic"}static revokeObjectURL(x){t.revoked.push(x)}};
 const ctx={document:doc,URL:u,Blob,AbortController,AbortSignal,Error,Promise,performance:{now:()=>opts.clock?.()??1},setTimeout:timeout,clearTimeout:clear,NodeFilter:{SHOW_TEXT:4},
  HTMLElement:El,HTMLImageElement:Img,SVGElement:class{},HTMLSelectElement:class{},Image:Img,getComputedStyle:()=>({overflowX:"visible",overflowY:"visible",backgroundColor:"white"}),window:{matchMedia:()=>({matches:false}),setTimeout:timeout,clearTimeout:clear},
  requestAnimationFrame:fn=>{const k=++t.n;raf.set(k,1);queueMicrotask(()=>{if(raf.delete(k)){t.frames++;fn()}});return k},cancelAnimationFrame:k=>raf.delete(k),
  fetch:(url,opt)=>{t.reads.push([url,opt.signal]);if(t.mode==="head")return Promise.resolve({ok:true,json:()=>t.body.promise});return Promise.resolve({ok:true,blob:()=>t.body.promise})},
  navigator:{clipboard:{write:items=>{t.clipboard.push(items);return t.later.promise}}},ClipboardItem:class{constructor(items){this.items=items}}};
 function loadUnit(file,imports={}){const js=compiled.get(file)??ts.transpileModule(source(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;compiled.set(file,js);
  const exp={};vm.runInNewContext("(function(exports,require){"+js+"\n})",ctx)(exp,name=>{if(!Object.hasOwn(imports,name))throw Error("unexpected import "+name);return imports[name]});return exp}
 const rasterLimit=loadUnit("../../../shared/png-raster-limit.ts");
 const step=loadUnit("png-capture-step.ts"),aspect=loadUnit("png-aspect.ts",{"../../../shared/png-raster-limit":rasterLimit});
 const assets=loadUnit("png-capture-assets.ts",{"./png-capture-step":step});
 const viewport={authoredCanvasRect:el=>opts.rect?.(el,t)??({width:23,height:11})};
 const layout=loadUnit("png-capture-layout.ts",{"../canvas-geometry":viewport,"./png-capture-step":step,"./png-aspect":aspect});
 // This adapter never mounts a quarter. Any accidental use of its real-DOM proof
 // must fail loudly rather than making an unverified quarter appear settled.
 const api=loadUnit("export-chart-png.ts",{"../download-blob":loadUnit("../download-blob.ts"),"./quarter-axis-proof":{hasSettledQuarterInk(){throw Error("quarter ink is not modeled in this adapter")}},"./png-capture-layout":layout,"./png-capture-step":step,"./png-capture-assets":assets,"html-to-image":{toSvg:async(_node,options)=>{assert.ok(options.fetchRequestInit.signal instanceof AbortSignal);t.svg++;return "data:image/svg+xml,synthetic"}},
 "../canvas-geometry":viewport,"./png-frame":mode==="pinned-settings"||opts.native?loadUnit("png-frame.ts",{"../../../shared/figure-frame":{frameLimits:{borderWidth:[0,16],radius:[0,80]}},"./png-aspect":aspect}):{pngFrame:()=>undefined},"./png-aspect":aspect});
 function actualHead(){
  const library=loadUnit("../../../shared/work-library.ts",{"./ranking":{}});
  const binding=loadUnit("../work-session-headers.ts",{"../../shared/work-library":library,"./studio/work-conflict":loadUnit("../studio/work-conflict.ts")});
  binding.bindLibrary("synthetic");
  const head=loadUnit("../live-work-head.ts",{
   "../../shared/import-api":{apiPrefix:"/api/v1"},"../../shared/work-items":{itemsRoute:"/work-items"},
   "../../shared/work-library":library,"./work-attempt":loadUnit("../work-attempt.ts"),"./work-session-headers":binding,
   "./studio/work-conflict":loadUnit("../studio/work-conflict.ts"),
  });
  return loadUnit("../live-export-head.ts",{"./live-work-head":head}).verifyExportHead;
 }
 return {t,api,card,fire,sent,actualHead,useUnit:loadUnit,setPreferences:(q,a)=>{doc.documentElement.dataset.pngQuality=q;doc.documentElement.dataset.pngAspect=a;},async clean(){await tick();assert.deepEqual(bodyEl.children,[card]);assert.ok(t.stage.every(n=>n.parentElement===null));assert.ok(t.canvases.every(c=>c.width===0&&c.height===0))}};
}
test("timeout at actual image-body, decode, and encoder entry cleans up and late completion cannot download",async()=>{
 for(const mode of ["fetch","decode","canvas"]){
  const {t,api,card,fire,sent,clean}=platform(mode);const p=api.exportChartPng(card,"test","white");
  await until(()=>mode==="fetch"?t.reads.length:mode==="decode"?t.decodeHit:t.cb);assert.ok(t.stage[0].parentElement);
  fire(mode==="fetch"?90000:60000);await assert.rejects(p,/PNG .*超时/);await clean();
  if(mode==="fetch"){assert.equal(t.reads[0][0],"http://example.invalid/picture-selected.png");assert.ok(t.reads[0][1].aborted);t.body.resolve(new Blob([], {type:"image/png"}))}
  if(mode==="decode"){assert.equal(t.images.at(-1).src,"");t.later.resolve()}
  if(mode==="canvas")t.cb(sent);
  await tick();await tick();assert.deepEqual(t.anchors,[]);assert.deepEqual(t.url,[]);
 }
});
test("successful entry passes exact encoder blob and selected 4x dimensions; final stale gate prevents download",async()=>{
 const {t,api,card,sent,clean}=platform("success");
 await api.exportChartPng(card,"proof","white",async()=>{});await clean();
 assert.deepEqual(t.encoded,[[92,44,"image/png"]]);assert.equal(t.url[0],sent);const ihdr=Buffer.from(await t.url[0].arrayBuffer());assert.deepEqual([ihdr.readUInt32BE(16),ihdr.readUInt32BE(20)],[92,44]);assert.deepEqual(t.anchors,[["proof.png","blob:synthetic"]]);
 const stale=platform("success");await assert.rejects(stale.api.exportChartPng(stale.card,"never","white",async()=>{throw Error("changed version")}),/changed version/);await stale.clean();assert.equal(stale.t.encoded.length,1);assert.deepEqual(stale.t.url,[]);assert.deepEqual(stale.t.anchors,[]);
});
test("clipboard receives verified PNG bytes once; lost OS acknowledgment is not a verified failure to copy or permission to copy twice",async()=>{
 const {t,api,card,sent,fire,clean}=platform("clipboard");
 const p=api.copyChartPng(card,"white",async()=>{});await until(()=>[...t.timer.values()].some(x=>x.ms===30000)&&t.canvases.length&&t.canvases[0].width===0);
 assert.equal(t.clipboard.length,1);assert.equal(await t.clipboard[0][0].items["image/png"],sent);
 fire(30000);await assert.rejects(p,e=>e.message.startsWith("复制结果未确认：系统未返回剪贴板回执")&&!e.message.includes("失败")&&e.message.includes("不要重复复制"));t.later.resolve();await clean();assert.equal(t.clipboard.length,1);assert.deepEqual(t.anchors,[]);
});
test("two live verifier GET abort points: old view cannot deliver, even if late body is valid", async()=>{
 for(const when of ["before","after"]){
  const {t,api,card,actualHead,clean}=platform("head"), ctrl=new AbortController(),head=actualHead();
  const want={library:"synthetic",kind:"chart",id:"card1",version:2};
  const verify=signal=>head(want,signal);
  const p=api.exportChartPng(card,"never","white",when==="after"?verify:undefined,"authored",{signal:ctrl.signal,before:when==="before"?verify:undefined});
  await until(()=>t.reads.length===1);assert.equal(t.reads[0][0],"/api/v1/work-items");assert.equal(t.reads[0][1].aborted,false);
  ctrl.abort(new Error("synthetic view switch"));await assert.rejects(p,/synthetic view switch/);
  assert.ok(t.reads[0][1].aborted);assert.equal(t.encoded.length,when==="before"?0:1);assert.deepEqual(t.anchors,[]);await clean();
  t.body.resolve({items:[{...want,trashed:false}]});await tick();assert.deepEqual(t.url,[]);assert.deepEqual(t.anchors,[]);
 }
});

test("batch render and retry use one frozen density and aspect despite preference changes; ordinary preview and authored frames remain independent",async()=>{
 const {api,card,t,setPreferences,clean}=platform("pinned-settings");
 setPreferences("3","custom:18:32");const pinned=api.capturePngSettings();
 assert.ok(Object.isFrozen(pinned)&&Object.isFrozen(pinned.aspect));assert.deepEqual([pinned.ratio,pinned.aspect.width,pinned.aspect.height],[3,9,16]);
 const render=()=>api.previewPinnedChartPng(card,"white","authored",pinned);
 const first=Buffer.from(await (await render()).arrayBuffer());assert.deepEqual([first.readUInt32BE(16),first.readUInt32BE(20)],[72,128]);
 setPreferences("2","16:9");const retry=Buffer.from(await (await render()).arrayBuffer());assert.deepEqual(first,retry);
 const now=Buffer.from(await (await api.previewChartPng(card,"white","authored")).arrayBuffer());
 assert.deepEqual([now.readUInt32BE(16),now.readUInt32BE(20)],[48,27]);assert.notDeepEqual(now,first);
 Object.assign(card.dataset,{figureFrame:"",frameBorderWidth:"0",frameRadius:"0",frameBorderColor:"#123456",frameRatio:"1:1"});
 const framed=Buffer.from(await (await render()).arrayBuffer());assert.deepEqual([framed.readUInt32BE(16),framed.readUInt32BE(20)],[69,69]);
 assert.deepEqual(t.anchors,[]);await clean();
});

test("oversize native paper refuses before font scans/encoding only with stable warm layout; uncertain geometry uses the original path",async()=>{
 // An actual 12,004 px edge (4x), no promotion of row counts to pixel counts.
 const tall=el=>el.clone?({width:220,height:3001}):({width:23,height:11});
 for(const [opts,expectedScans,nativeHelp] of [
  [{native:true},0,true],[{native:true,coldFonts:true},1,true],[{native:true,replaced:true},1,true],
  [{native:true,moving:true},1,true],[{},1,false],
 ]){
  const v=platform("oversize",{...opts,rect:tall});
  await assert.rejects(v.api.exportChartPng(v.card,"never","white"),e=>e.message.includes("880 × 12004")&&e.message.includes("12,000")&&e.message.includes("打印 / 另存 PDF")===nativeHelp);
  assert.equal(v.t.fontsScans,expectedScans);assert.equal(v.t.svg,0);assert.equal(v.t.canvases.length,0);assert.deepEqual(v.t.anchors,[]);await v.clean();
 }
 const shrinks=platform("oversize",{native:true,rect:(el,st)=>el.clone&&st.frames===0?{width:220,height:3001}:{width:23,height:11}});
 await shrinks.api.exportChartPng(shrinks.card,"small","white");assert.equal(shrinks.t.fontsScans,1);assert.equal(shrinks.t.svg,1);assert.deepEqual(shrinks.t.encoded,[[92,44,"image/png"]]);await shrinks.clean();
});
test("exact caps allow equality; author frame wins before early refusal, and opaque/transparent follow the same gate",async()=>{
 const pp=(w,h)=>platform("oversize",{native:true,rect:el=>el.clone?{width:w,height:h}:{width:23,height:11}});
 for(const [w,h] of [[3000,11],[2000,2000]]){
  const v=pp(w,h);await v.api.exportChartPng(v.card,"within","white");assert.equal(v.t.fontsScans,1);assert.deepEqual(v.t.encoded,[[w*4,h*4,"image/png"]]);await v.clean();
 }
 const over=pp(2001,2000);await assert.rejects(over.api.exportChartPng(over.card,"never","white"),/6,400 万像素/);
 assert.equal(over.t.fontsScans,0);assert.equal(over.t.svg,0);await over.clean();
 const v=pp(2200,50);v.setPreferences("4","original");Object.assign(v.card.dataset,{figureFrame:"",frameBorderWidth:"0",frameRadius:"0",frameBorderColor:"#123456",frameRatio:"9:16"});
 for(const paper of ["authored","transparent"])await assert.rejects(v.api.previewChartPng(v.card,"white",paper),e=>e.message.includes("8802 × 15648")&&e.message.includes("外框与画布"));
 assert.equal(v.t.fontsScans,0);assert.equal(v.t.svg,0);assert.deepEqual(v.t.anchors,[]);await v.clean();
});

test("unrenderable native paper supplies no usable clipboard pixels and does not retry the OS write",async()=>{
 const v=platform("oversize",{native:true,rect:el=>el.clone?{width:120,height:4100}:{width:23,height:11}});
 const op=v.api.copyChartPng(v.card,"white");await assert.rejects(op,/12,000 像素/);
 assert.equal(v.t.clipboard.length,1);await assert.rejects(v.t.clipboard[0][0].items["image/png"],/12,000 像素/);
 v.t.later.resolve();assert.equal(v.t.svg,0);assert.equal(v.t.fontsScans,0);assert.equal(v.t.canvases.length,0);assert.deepEqual(v.t.anchors,[]);await v.clean();
});

test("clipboard explicit refusal stays a failure; an adapter-confirmed acknowledgment succeeds, each with one activation",async()=>{
 const denied=platform("clipboard"),fail=denied.api.copyChartPng(denied.card,"white");
 denied.t.later.reject(new Error("系统拒绝剪贴板权限。"));await assert.rejects(fail,e=>e.message.startsWith("复制图片失败：")&&e.message.includes("拒绝")&&!e.message.includes("未确认"));
 assert.equal(denied.t.clipboard.length,1);await denied.clean();
 const good=platform("clipboard"),ok=good.api.copyChartPng(good.card,"white");
 await until(()=>[...good.t.timer.values()].some(x=>x.ms===30000)&&good.t.canvases.length&&good.t.canvases[0].width===0);
 assert.equal(await good.t.clipboard[0][0].items["image/png"],good.sent);good.t.later.resolve();await ok;
 assert.equal(good.t.clipboard.length,1);await good.clean();
});

test("switching a view after verified bytes cannot retract them: unknown, known acceptance, and known refusal stay distinct",async()=>{
 for(const state of ["pending","accepted","refused"]){
  const got=[],v=platform("clipboard"),controller=new AbortController(),p=v.api.copyChartPng(v.card,"white",async()=>{},{signal:controller.signal},x=>got.push(x));
  // This adapter really consumes the already-fulfilled ClipboardItem data; no claim about the OS.
  assert.equal(await v.t.clipboard[0][0].items["image/png"],v.sent);
  if(state==="accepted")v.t.later.resolve();if(state==="refused")v.t.later.reject(new Error("系统明确拒绝写入。"));
  await Promise.resolve();controller.abort(new Error("视图已切换"));
  if(state==="pending")await assert.rejects(p,e=>e.message.startsWith("复制结果未确认：")&&e.message.includes("不要重复复制")&&!e.message.includes("失败"));
  if(state==="refused")await assert.rejects(p,e=>e.message.startsWith("复制图片失败：")&&e.message.includes("系统明确拒绝"));
  if(state==="accepted")await p;
  if(state==="pending")v.t.later.resolve();await v.clean();assert.deepEqual(got,[state==="pending"?"unknown":state]);assert.equal(v.t.clipboard.length,1);assert.deepEqual(v.t.anchors,[]);
 }
 // Before a verified blob exists the originally supplied promise rejects and no pixels are available.
 const v=platform("head"),controller=new AbortController(),head=v.actualHead();
 const early=[],p=v.api.copyChartPng(v.card,"white",undefined,{signal:controller.signal,before:s=>head({library:"synthetic",kind:"chart",id:"card1",version:2},s)},x=>early.push(x));
 await until(()=>v.t.reads.length===1);controller.abort(new Error("成图前视图已切换"));
 await assert.rejects(p,e=>e.message.startsWith("复制图片失败：")&&!e.message.includes("未确认"));
 await assert.rejects(v.t.clipboard[0][0].items["image/png"],/成图前视图已切换/);
 assert.equal(v.t.canvases.length,0);assert.equal(v.t.clipboard.length,1);v.t.later.resolve();await v.clean();assert.deepEqual(early,[]);
});

test("an actual positive clipboard acknowledgment is not unknown just because the browser resumed after the clock deadline",async()=>{
 let at=1;const v=platform("clipboard",{clock:()=>at});
 const p=v.api.copyChartPng(v.card,"white");
 await until(()=>[...v.t.timer.values()].some(x=>x.ms===30000)&&v.t.canvases.length&&v.t.canvases[0].width===0);
 assert.equal(await v.t.clipboard[0][0].items["image/png"],v.sent);
 // Resolve the adapter, then advance its monotonic clock before promise jobs run.
 // No actual system clipboard or repeat write is performed.
 v.t.later.resolve();at=30_002;await p;
 assert.equal(v.t.clipboard.length,1);assert.deepEqual(v.t.anchors,[]);await v.clean();
});

test("gallery copy follows the actual library binding even when A → B → A precedes React cleanup; never reissue the clipboard request",async()=>{
 for(const phase of ["same","early","pending","accepted","refused"]){
  const v=platform("clipboard"),A="synthetic-A",B="synthetic-B",id="source-A",held=pending(),errors=[];
  const binding=v.useUnit("../work-session-headers.ts",{"../../shared/work-library":{sampleHeaders:{}},"./studio/work-conflict":v.useUnit("../studio/work-conflict.ts")});
  const previous=v.useUnit("../previous-png-copy.ts"),store=previous.previousCopyNotices();
  const values=[];let finished=false,heads=0,readAborted=false;
  const deps={"../download-blob":v.useUnit("../download-blob.ts"),react:{useMemo:fn=>fn(),useRef:value=>({current:value}),useLayoutEffect:fn=>{fn();},
   useState:initial=>{const i=values.length;values.push(initial);return [initial,val=>{values[i]=val;if(i===0&&val===null)finished=true;}];}},
   "../work-session-headers":binding,"../previous-png-copy":previous,"../previous-png-copy-notice":{usePreviousCopyStore:()=>store},
   "./export-chart-png":v.api,"./export-activation":v.useUnit("export-activation.ts"),"./joined-charts":{isFigureDraft:()=>false},
   "./chart-surface":{chartBackground:()=>"#fff"},"../live-export-head":{verifyExportHead:async(head,signal)=>{
     assert.equal(head.id,id);assert.equal(head.version,7);assert.ok(signal instanceof AbortSignal);heads++;
     if(phase==="early"&&heads===1)await new Promise((ok,no)=>{const stop=()=>{readAborted=true;no(signal.reason);};
       signal.addEventListener("abort",stop,{once:true});held.promise.then(()=>{signal.removeEventListener("abort",stop);ok();});});
   }}};
  for(const name of ["../../../shared/charts/histogram-native-svg","../../../shared/charts/native-observation-svg",
   "../../../shared/charts/native-observation-order","../studio/publication-svg-fonts","../../../shared/charts/native-vector-pagination",
   "./native-print-guard","./native-vector-attempt","./native-svg-pages-print"])deps[name]={}; // non-PNG paths are not driven
  binding.bindLibrary(A);
  const work={id,base:{id,version:7,body:{id,kind:"chart"}},status:"saved",dirty:false},source={id,spec:{kind:"histogram"},appearance:{theme:"aa"}};
  const h=v.useUnit("use-chart-image.ts",deps).useChartImage(source,s=>{if(s)errors.push(s);},{},A,()=>work);
  h.card.current=v.card;h.handleCopyPng({currentTarget:{},detail:1});await until(()=>v.t.clipboard.length===1);
  let delivered=0,rejected=0;const doneBlob=v.t.clipboard[0][0].items["image/png"].then(blob=>{assert.equal(blob,v.sent);delivered++;},()=>{rejected++;});
  if(phase==="early"){
   await until(()=>heads===1);binding.bindLibrary(B);binding.bindLibrary(A);held.resolve();v.t.later.resolve();
  }else{
   await until(()=>delivered===1&&[...v.t.timer.values()].some(x=>x.ms===30000));
   if(phase==="accepted"){v.t.later.resolve();await Promise.resolve();}
   if(phase==="refused"){v.t.later.reject(new Error("明确拒绝"));await Promise.resolve();}
   if(phase!=="same"){binding.bindLibrary(B);binding.bindLibrary(A);}else v.t.later.resolve();
  }
  await until(()=>finished);await doneBlob;
  assert.equal(v.t.clipboard.length,1);assert.equal(v.t.anchors.length,0);assert.deepEqual(errors,[]);
  assert.equal(heads,phase==="early"?1:2);assert.equal(readAborted,phase==="early");
  assert.deepEqual([delivered,rejected,v.t.encoded.length],phase==="early"?[0,1,0]:[1,0,1]);
  assert.equal(Boolean(values[1]),phase==="same");assert.equal(values[2],null);
  const n=store.snapshot();assert.deepEqual([n.accepted,n.unknown,n.refused],
    [Number(phase==="accepted"),Number(phase==="pending"),Number(phase==="refused")]);
  v.t.later.resolve();binding.bindLibrary();await v.clean();
 }
});
