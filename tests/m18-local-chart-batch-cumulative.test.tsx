import assert from "node:assert/strict";
import {test} from "node:test";
import {renderToStaticMarkup} from "react-dom/server";
import {readChartDocument} from "../src/shared/charts/chart-document";
import {CumulativeView} from "../src/app/builder/chart-library/sample-statistics-views";
import {StylePreview} from "../src/app/builder/chart-library/chart-preview";
import {ChartPaper,ChartView,chartDrawing} from "../src/app/builder/chart-library/chart-library-artwork";
import {separatesCumulativeControls} from "../src/shared/charts/cumulative-paper";
import {verifiedLocalChartPng} from "../src/app/builder/studio/local-chart-batch-read";
import {cumulativeBatchExpected,readCumulativeBatchLayout,waitCumulativeBatchLayout} from "../src/app/builder/chart-library/cumulative-paper-ready";
import {LocalChartBatchFailure} from "../src/shared/local-chart-batch";

const fixture={"kind":"cumulative","title":"M18 合成累计·同名双零","description":"只计选中且可见的原始耗时。","source":"隔离合成样例","referenceUrl":"#","valuesEdited":true,"measures":[{"label":"耗时（ms）","unit":"ms","format":"number","scale":"linear","better":"lower","reversed":true}],"rows":[{"name":"同名","provider":"合成","group":"甲","values":[0]},{"name":"同名","provider":"合成","group":"甲","values":[0]},{"name":"记录2","provider":"合成","group":"甲","values":[2]},{"name":"记录3","provider":"合成","group":"甲","values":[null]},{"name":"记录4","provider":"合成","group":"甲","values":[999],"hidden":true},{"name":"记录5","provider":"合成","group":"甲","values":[-99]}],"selection":[4,3,2,0,1],"libraryAppearance":{"theme":"aa","paletteMode":"provider","labelPosition":"auto","figureStyle":{"version":1,"background":"#fbfaf8","text":"#363e48","grid":"#deddd8","accent":"#176543","positive":"#356f63","neutral":"#656471","negative":"#925165","distribution":"#8879a6","palette":["#79689e","#378273","#b45852","#477e9d","#876278","#836633"],"font":"editorial","fontSize":14,"fontWeight":500,"barWidth":10,"radius":5,"spacing":10,"lineStyle":"auto","pointShape":"auto","labelPosition":"auto","legend":"top","frame":{"version":1,"layout":"compact","ratio":"1:1","title":"small","subtitle":"small","watermark":"bottom","source":"bottom","legend":"auto","padding":31,"plotHeight":0,"borderWidth":0,"borderColor":"#e2e5ec","radius":0,"background":"auto","gap":6}}}};
function specFor(raw:unknown=fixture){const s=readChartDocument(JSON.stringify(raw)).spec;if(s.kind!=="cumulative")throw Error("fixture");return s;}
function empty(){return specFor({...fixture,rows:fixture.rows.map(r=>({...r,values:[null]}))});}
test("cumulative: ordinary saved selection, counts, label, direction and real empty state; SSR's minimum is not a measurement",()=>{
 const s=specFor(),e=cumulativeBatchExpected(s);assert.deepEqual(e,{label:"耗时（ms）",thresholds:2});
 const html=renderToStaticMarkup(<CumulativeView spec={s}/>);assert.match(html,/有值 3 \/ 4 项/);
 assert.match(html,/viewBox="0 0 250 197"/);assert.ok(!html.includes("data-cumulative-measured-width"));
 assert.match(html,/<span>2<\/span><span>0<\/span>/);
 assert.match(html,/耗时（ms） · 越低越好 · 反向轴/);assert.ok(!html.includes("999")&&!html.includes("隔离合成样例"));
 assert.match(html,/<title>0 · 2\/3<\/title>/);assert.match(html,/<title>2 · 3\/3<\/title>/);
 assert.match(html,/<td>0<\/td><td>2<\/td>/);assert.match(html,/<td>2<\/td><td>3<\/td>/);
 assert.equal((html.match(/<circle\b/g)??[]).length,2);assert.match(html,/<details[^>]+data-export-exclude="true"/);
 const allMissing=empty(),allHidden=specFor({...fixture,rows:fixture.rows.map(r=>({...r,hidden:true}))});
 for(const noValues of [allMissing,allHidden]){
  assert.equal(cumulativeBatchExpected(noValues).thresholds,0);
  const view=renderToStaticMarkup(<CumulativeView spec={noValues}/>);assert.match(view,/role="status">所选范围内没有「耗时（ms）」的有效测量。/);assert.ok(!view.includes("<svg"));
 }
});
test("saved ordinary cumulative scope accepts only a linear numeric measure, honors both head guards and rejects other formats/protected envelopes before any draw",async()=>{
 const png=new Blob([new Uint8Array(24)],{type:"image/png"});
 for(const [mode,r,code] of [
  ["ok",fixture,null],["empty",{...fixture,rows:fixture.rows.map(r=>({...r,values:[null]}))},null],
  ...["percent","usd","date"].map(format=>[format,{...fixture,measures:[{...fixture.measures[0],format}]}, "cumulativeAxis"]),
  ["log",{...fixture,measures:[{...fixture.measures[0],scale:"log"}],rows:fixture.rows.map(r=>({...r,values:r.values.map(v=>v===null?null:Math.max(1,v))}))},"cumulativeAxis"],
  ...[undefined,{...fixture.libraryAppearance.figureStyle.frame,layout:"report"},
    {...fixture.libraryAppearance.figureStyle.frame,ratio:"16:9"}, {...fixture.libraryAppearance.figureStyle.frame,ratio:"auto"},
    {...fixture.libraryAppearance.figureStyle.frame,aspectInkWidth:400},{...fixture.libraryAppearance.figureStyle.frame,plotHeight:200}]
    .map(frame=>["unverified paper",{...fixture,libraryAppearance:{...fixture.libraryAppearance,figureStyle:{...fixture.libraryAppearance.figureStyle,frame}}},"cumulativeFrame"]),
  ["protected",{type:"wildbench-protected-paired",...fixture},"protected"],
 ] as [string,unknown,string|null][]){
  const events:string[]=[];const run=verifiedLocalChartPng("cumulative-library",{kind:"chart",version:1,id:"cum-v1",title:fixture.title},()=>true,async d=>{
   events.push("draw");assert.equal(d.spec.kind,"cumulative");return png;
  },{library:()=>"cumulative-library",verify:async h=>{assert.equal(h.version,1);events.push("head");},read:async id=>{events.push("body");return {id,version:1,body:{id,kind:"chart",document:JSON.stringify(r)}};}});
  if(code){await assert.rejects(run,(e:unknown)=>e instanceof LocalChartBatchFailure&&e.code===code,mode);assert.deepEqual(events,["head","body"]);}
  else{assert.equal(await run,png,mode);assert.deepEqual(events,["head","body","draw","head"]);}
 }
});
const rect=(w:number,h:number)=>({width:w,height:h,left:15,top:4});
function surface(shouldBeEmpty=false){
 const model={w:512,height:600,measured:0,viewWidth:250,viewHeight:197,marks:2,panels:1,hiddenSvg:false,duplicateSvg:false,
   state:shouldBeEmpty,fonts:"loaded",attached:true,finite:true};
 const panel={isConnected:true,get clientWidth(){return model.w;},get dataset(){return {cumulativeMeasuredWidth:model.measured?String(model.measured):undefined};},
  getBoundingClientRect:()=>rect(model.w,180),scrollWidth:512,scrollHeight:180,
  querySelectorAll:(s:string):unknown[]=>s==="svg"?(shouldBeEmpty||model.hiddenSvg?[]:model.duplicateSvg?[svg,svg]:[svg]):model.state?[status]:[]};
 const svg={parentElement:panel,isConnected:true,get viewBox(){return {baseVal:{x:0,y:0,width:model.viewWidth,height:model.viewHeight}};},
   getAttribute:(k:string)=>k==="role"?"img":"耗时（ms）累计分布",getBoundingClientRect:()=>rect(model.w,160),
   querySelectorAll:()=>Array.from({length:model.marks},()=>({getAttribute:()=>model.finite?"12":"NaN"}))};
 const status={parentElement:panel,isConnected:true,textContent:"所选范围内没有「耗时（ms）」的有效测量。",getBoundingClientRect:()=>rect(200,20)};
 const paper={get isConnected(){return model.attached;},dataset:{chartKind:"cumulative"},get ownerDocument(){return {fonts:{status:model.fonts}};},
   getBoundingClientRect:()=>rect(580,model.height),scrollWidth:580,scrollHeight:600,querySelectorAll:()=>Array.from({length:model.panels},()=>panel)};
 return {m:model,paper:paper as unknown as HTMLElement,status};
}
test("actual measurement required even at the 250 floor; reject stale width, duplicate panels/marks, pending fonts, missing empty message and invalid coordinates",()=>{
 const s=surface(),check=()=>readCumulativeBatchLayout(s.paper,cumulativeBatchExpected(specFor()));
 assert.equal(check(),undefined);s.m.w=214;assert.equal(check(),undefined);s.m.measured=214;assert.ok(check());
 for(const [key,val] of Object.entries({attached:false,w:0,measured:213,viewHeight:198,marks:1,panels:2,hiddenSvg:true,duplicateSvg:true,state:true,fonts:"loading",finite:false})){
   const k=key as keyof typeof s.m,old=s.m[k];Object.assign(s.m,{[k]:val});assert.equal(check(),undefined,key);Object.assign(s.m,{[k]:old});
 }
 s.m.w=s.m.measured=512;assert.equal(check(),undefined);s.m.viewWidth=512;assert.ok(check());
 const z=surface(true),expectEmpty=cumulativeBatchExpected(empty());z.m.measured=512;assert.ok(readCumulativeBatchLayout(z.paper,expectEmpty));
 assert.equal(readCumulativeBatchLayout(z.paper,cumulativeBatchExpected(specFor())),undefined);z.status.textContent="加载中";assert.equal(readCumulativeBatchLayout(z.paper,expectEmpty),undefined);
});
test("distinct paints must agree after last change; refusal/abort does not draw or survive to another frame",async()=>{
 const s=surface(),c=new AbortController();let frames=0;
 await waitCumulativeBatchLayout(s.paper,specFor(),()=>true,c.signal,async()=>{frames++;
   if(frames===2){s.m.measured=s.m.viewWidth=512;}if(frames===3)s.m.height=612;
 });assert.equal(frames,4);
 s.m.measured=0;let count=0;await assert.rejects(waitCumulativeBatchLayout(s.paper,specFor(),()=>true,c.signal,async()=>{count++;}),e=>e instanceof LocalChartBatchFailure&&e.code==="cumulativeLayout");assert.equal(count,180);
 const stop=new AbortController(),reason=new Error("caller cancelled");let abortedFrames=0;
 await assert.rejects(waitCumulativeBatchLayout(s.paper,specFor(),()=>true,stop.signal,async()=>{abortedFrames++;stop.abort(reason);}),e=>e===reason);assert.equal(abortedFrames,1);
});

test("the temporary cumulative paper omits the foreground threshold control ID without changing its chart, rows or source values",()=>{
 const spec=specFor(),live=<CumulativeView spec={spec}/>;
 const a=renderToStaticMarkup(live),b=renderToStaticMarkup(<StylePreview.Provider value={true}>{live}</StylePreview.Provider>);
 assert.equal(a.match(/ id="library-cumulative-values"/g)?.length,1);
 assert.equal(b.includes('id="library-cumulative-values"'),false);
 assert.equal(a.replace(' id="library-cumulative-values"',''),b);
});

test("fitted cumulative paper has neither invented control spacers nor private selection state in its ink; legacy control slots remain inline",()=>{
 const full=readChartDocument(JSON.stringify(fixture)),s=full.spec,appearance=full.appearance;
 if(s.kind!=="cumulative" || !appearance.figureStyle?.frame)throw new Error("fixture");
 const frame=appearance.figureStyle.frame, drawing=chartDrawing(s,appearance),noop=()=>{};
 const art=(place:"gallery"|"sample",f:typeof frame|undefined,draft?:string)=>renderToStaticMarkup(
  <ChartPaper spec={s} drawing={drawing} frame={f} place={place} rangeControlHost={null}
    inlineTitle={place==="gallery"?{available:true,value:draft,start:noop,save:noop,change:noop,cancel:noop}:undefined}>
   <StylePreview.Provider value={place==="sample"}><ChartView spec={s} library={{settings:appearance,update:noop}}
    paletteMode={appearance.paletteMode} labelPosition={drawing.position} dark={drawing.dark} selectionVisible={place==="gallery"}
    onSelect={noop} onWeightsChange={noop}/></StylePreview.Provider>
  </ChartPaper>);
 assert.equal(separatesCumulativeControls(s,frame),true);
 for(const [mode,draft] of [["gallery",undefined],["gallery","未保存草稿"],["sample",undefined]] as const){
  const html=art(mode,frame,draft);
  assert.ok(!/改标题|更改图表标题|未保存草稿|选择对象|查看 2 个阈值|library-model-selection/.test(html));
  assert.match(html,/data-frame-role="title"[^>]*><span[^>]*><\/span>M18 合成累计·同名双零/);
  assert.match(html,/有值 3 \/ 4 项/);assert.match(html,/0 · 2\/3/);assert.match(html,/2 · 3\/3/);
  assert.match(html,/耗时（ms） · 越低越好 · 反向轴/);
 }
 for(const f of [undefined,{...frame,layout:"report" as const},{...frame,ratio:"auto" as const}]){
  assert.equal(separatesCumulativeControls(s,f),false);
  const legacy=art("gallery",f);assert.match(legacy,/改标题/);assert.match(legacy,/library-model-selection/);
  assert.match(legacy,/library-cumulative-values/);assert.match(legacy,/<td>0<\/td><td>2<\/td>/);
 }
});
