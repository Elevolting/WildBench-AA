import { createRequire } from "node:module";
import assert from "node:assert/strict";
import {test} from "node:test";
import {readChartDocument} from "../src/shared/charts/chart-document";
import {aggregateNativeQuarterSeries} from "../src/shared/charts/quarter-aggregation";
import {shortQuarterAxes,quarterLabelsFit,type QuarterAxes} from "../src/shared/charts/quarter-metric-axes";
import {actualQuarterAxes,hasSettledQuarterInk} from "../src/app/builder/chart-library/quarter-axis-proof";
import {LocalChartBatchFailure,supportsLocalChartBatchKind} from "../src/shared/local-chart-batch";
import {verifiedLocalChartPng} from "../src/app/builder/studio/local-chart-batch-read";

const fixture={"kind":"quarter","title":"合成季度中位数 · R14 独立对照","description":"按 UTC 自然季度；二季度未观测，三季度为有效零。","source":"隔离合成记录","referenceUrl":"#","x":{"label":"日期","format":"date","scale":"linear","better":"higher","reversed":false},"y":{"label":"耗时（ms）","unit":"ms","format":"number","scale":"linear","better":"lower","reversed":true},"quarterAggregation":"median","seriesRole":"metric","points":[{"name":"指标甲","provider":"合成","series":"指标甲","x":1727740800000,"y":2},{"name":"指标甲","provider":"合成","series":"指标甲","x":1711929599999,"y":2},{"name":"指标甲","provider":"合成","series":"指标甲","x":1719792000000,"y":0},{"name":"指标甲","provider":"合成","series":"指标甲","x":1704067200000,"y":0}]};
function s(raw:unknown=fixture){const d=readChartDocument(JSON.stringify(raw)).spec;if(d.kind!=="quarter")throw Error("quarter");return d;}
function from(d:ReturnType<typeof s>){const g=aggregateNativeQuarterSeries(d.points,"median");return shortQuarterAxes(d,g);}
test("explicit short UTC metric median: one transparent numeric grid, missing slot and zero stay separate; do not touch original rows",()=>{
 const d=s(),before=JSON.stringify(d),g=aggregateNativeQuarterSeries(d.points,"median"),p=shortQuarterAxes(d,g)!;
 assert.deepEqual(g.quarters.map(a=>a.values[0]),[1,null,0,2]);assert.deepEqual(p.x,["2024 Q1","2024 Q2","2024 Q3","2024 Q4"]);
 assert.deepEqual(p.y,[0,.5,1,1.5,2]);assert.deepEqual(p.yt,["0","0.5","1","1.5","2"]);
 assert.equal(p.reversed,true);assert.equal(p.caption,"耗时（ms）");assert.equal(JSON.stringify(d),before);
 const bare=s({...fixture,y:{...fixture.y,label:"耗时"}});assert.equal(from(bare)?.caption,"耗时（ms）");
 const neg=s({...fixture,points:fixture.points.map((row,i)=>({...row,y:[-.003,-.001,0,.005][i]}))});
 const np=from(neg)!;assert.ok(np.y.length>=2&&np.y.length<=5&&np.y[0]<=-.003&&np.y.at(-1)!>=0);assert.equal(new Set(np.yt).size,np.y.length);
});
test("out-of-scope quarters keep automatic old axes instead of squeezing, converting or inventing glyphs",()=>{
 const d=s(),variants=[{...d,seriesRole:undefined},{...d,seriesRole:"model" as const},{...d,quarterAggregation:"sum" as const},
  {...d,x:{...d.x,reversed:true}},{...d,x:{...d.x,unit:"s"}},{...d,y:{...d.y,unit:"s"}},{...d,y:{...d.y,unit:undefined}},
  {...d,y:{...d.y,label:"极长".repeat(18)}},{...d,y:{...d.y,format:"percent" as const}},
  {...d,points:d.points.map(p=>({...p,y:1}))},{...d,points:d.points.map(p=>({...p,y:p.y*1.23456}))},
  {...d,points:d.points.map((p,i)=>({...p,series:i?"甲":"乙"}))},
  {...d,points:[...d.points,{...d.points[0],x:Date.UTC(2027,0,1)}]}];
 for(const item of variants)assert.equal(from(item),undefined);
});
const m=(width:number,height=13)=>({width,height});
test("real font boxes and plot determine the interval, not cached or assumed character widths",()=>{
 const p=from(s())!,x=p.x.map(()=>m(47)),y=p.y.map(()=>m(18)),c=m(62,13);
 assert.equal(quarterLabelsFit(p,600,365,x,y,c),true);
 assert.equal(quarterLabelsFit(p,0,365,x,y,c),false);
 assert.equal(quarterLabelsFit(p,600,200,x,y,c),false);
 assert.equal(quarterLabelsFit(p,600,365,[m(47),m(300),m(300),m(47)],y,c),false);
 assert.equal(quarterLabelsFit(p,600,365,[...x.slice(0,3),m(58)],y,c),false);
 assert.equal(quarterLabelsFit(p,600,365,x,[m(53),...y.slice(1)],c),false);
 assert.equal(quarterLabelsFit(p,600,365,x,y,m(301,14)),false);
});
test("installed Recharts numeric interval preserves the complete bounded tick sequence without reading the global font-size cache",()=>{
 const load = createRequire(__filename);
 const { getTicks }: typeof import("recharts/types/cartesian/getTicks") = load("recharts/lib/cartesian/getTicks");
 const { Global }: typeof import("recharts/types/util/Global") = load("recharts/lib/util/Global");
 const dom: { getStringSize: typeof import("recharts/types/util/DOMUtils").getStringSize } = load("recharts/lib/util/DOMUtils");
 const saved=dom.getStringSize,ssr=Global.isSsr,p=from(s())!;
 try{Global.set("isSsr",false);dom.getStringSize=()=>{throw Error("font cache cannot select these ticks")};
  for(const values of [p.x,p.y]){
   const ticks=values.map((value,i)=>({value,coordinate:60+i*80}));
   const chosen=getTicks({ticks,tick:true,orientation:values===p.x?"bottom":"left",interval:0,viewBox:{x:0,y:0,width:600,height:365},minTickGap:5},"11.5px","normal");
   assert.deepEqual(chosen,ticks);
  }
 }finally{dom.getStringSize=saved;Global.set("isSsr",ssr);}
});
function rect(x:number,y:number,width:number,height:number){return {x,y,width,height,left:x,top:y,right:x+width,bottom:y+height};}
function geometry(p:QuarterAxes){
 const node=(textContent:string,b:ReturnType<typeof rect>)=>({textContent,getBoundingClientRect:()=>b});
 const x=p.x.map((t,i)=>node(t,rect(60+140*i,330,44,13))),
  y=p.yt.map((t,i)=>node(t,rect(50,p.reversed?35+64*i:291-64*i,20,13))),c=[node(p.caption,rect(15,90,13,100))];
 const svg={isConnected:true,getBoundingClientRect:()=>rect(0,0,600,365),
   querySelectorAll:(q:string)=>q.startsWith(".recharts-xAxis")?x:q.endsWith(".recharts-label")?c:y};
 return {x,y,c,svg:svg as unknown as SVGSVGElement,node};
}
test("a nonempty surface alone cannot pass: all actual labels, direction, bounding boxes, registration required",()=>{
 const p=from(s())!;let g=geometry(p);assert.equal(actualQuarterAxes(g.svg,p),true);
 assert.equal(actualQuarterAxes(g.svg,{...p,reversed:false}),false);
 g.x.pop();assert.equal(actualQuarterAxes(g.svg,p),false);
 g=geometry(p);g.x[1]=g.node(p.x[1],rect(72,330,44,13));assert.equal(actualQuarterAxes(g.svg,p),false);
 g=geometry(p);g.x[1]=g.node(p.x[1],rect(180,330,44,13));assert.equal(actualQuarterAxes(g.svg,p),false);
 g=geometry(p);g.c[0]=g.node("耗时",rect(15,90,13,100));assert.equal(actualQuarterAxes(g.svg,p),false);
 assert.equal(hasSettledQuarterInk({querySelectorAll:()=>[]} as unknown as HTMLElement),true);
 assert.equal(hasSettledQuarterInk({querySelectorAll:()=>[{}]} as unknown as HTMLElement),false);
});
test("planning a quarter does not admit any private batch item: protected/read/versioned work boundary is unchanged",async()=>{
 const d=s();assert.ok(from(d));assert.equal(supportsLocalChartBatchKind("quarter"),false);
 const seen:string[]=[];
 const r=verifiedLocalChartPng("q-lib",{kind:"chart",id:"q-ordinary",title:fixture.title,version:1},()=>true,async()=>{
  seen.push("draw");return new Blob([]);},{library:()=>"q-lib",verify:async()=>{seen.push("head");},read:async id=>{seen.push("get");return {id,version:1,body:{id,kind:"chart",document:JSON.stringify(fixture)}};}});
 await assert.rejects(r,(e:unknown)=>e instanceof LocalChartBatchFailure&&e.code==="unsupported");assert.deepEqual(seen,["head","get"]);
});
