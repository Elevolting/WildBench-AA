import assert from "node:assert/strict";
import test from "node:test";
import {nativeObservationScene} from "../src/shared/charts/native-observation-svg";
import type {AreaBubbleChartSpec,BandLineChartSpec,ChartMeasure} from "../src/shared/charts/chart-spec";
const head={title:"域轴",description:"合成",source:"合成",referenceUrl:"#"};
const measure:ChartMeasure={label:"量",format:"number",scale:"linear",reversed:false,better:"higher"};
const bubble:AreaBubbleChartSpec={...head,kind:"area-bubble",x:measure,y:measure,measure,rows:[
  {id:"p1",name:"右上",provider:"合成",x:5,y:8,area:1},
  {id:"p2",name:"左下",provider:"合成",x:-2,y:-3,area:4}]};
const band:BandLineChartSpec={...head,kind:"band-line",x:{...measure,label:"日期",format:"date",unit:"UTC"},
  measure,rows:[{id:"a",name:"甲",provider:"合成",x:1000,low:0,value:0,high:0},
  {id:"b",name:"乙",provider:"合成",x:21000,low:6,value:6,high:6}]};
function extract(markup:string) {
  const axis=/<path d="M([0-9.-]+) ([0-9.-]+) V([0-9.-]+) H([0-9.-]+)"[^>]*>/.exec(markup);
  assert.ok(axis,"ordinary quantitative left/top/bottom/right axis");
  const [left,top,bottom,right]=axis.slice(1).map(Number);
  const points=[...markup.matchAll(/<circle cx="([0-9.-]+)" cy="([0-9.-]+)" r="([0-9.-]+)"/g)]
    .map(m=>({x:Number(m[1]),y:Number(m[2]),r:Number(m[3])}));
  return {left,top,bottom,right,points};
}
test("native SVG domain ends meet plotted extrema in all four orientations of both scene types",()=>{
 for(const x of [false,true])for(const y of [false,true]){
  const b:AreaBubbleChartSpec={...bubble,x:{...measure,reversed:x},y:{...measure,reversed:y}};
  const d:BandLineChartSpec={...band,x:{...band.x,reversed:x},measure:{...band.measure,reversed:y}};
  for(const s of [b,d]){
   const {left,top,right,bottom,points}=extract(nativeObservationScene(s).markup);
   assert.equal(points.length,2);
   assert.deepEqual([left,top,right,bottom],[Math.min(...points.map(p=>p.x)),Math.min(...points.map(p=>p.y)),Math.max(...points.map(p=>p.x)),Math.max(...points.map(p=>p.y))]);
   // A known high-X/high-Y observation is identifiable WITHOUT private IDs:
   // smaller bubble area, or second (later) endpoint on the data series.
   const upper=s.kind==="area-bubble"?points.reduce((a,b)=>a.r<b.r?a:b):points[1];
   assert.equal(upper.x,x?left:right);assert.equal(upper.y,y?bottom:top);
  }
 }
});
test("constant scales keep a single point centered, not a fabricated data range",()=>{
 const only={...bubble,rows:[bubble.rows[0]]};const scene=nativeObservationScene(only);
 const {left,right,top,bottom,points:[p]}=extract(scene.markup);
 assert.equal(p.x,(left+right)/2);assert.equal(p.y,(top+bottom)/2);
 assert.match(scene.text,/X 左 → 右：5 → 5/);assert.match(scene.text,/Y 下 → 上：8 → 8/);
});
test("band horizontal preference is separate from ascending/descending position and from Y",()=>{
 for(const better of ["lower","higher"] as const)for(const reversed of [false,true]){
  const src={...band,x:{...band.x,better,reversed},measure:{...measure,label:"成本",better:"lower" as const}};
  const date=nativeObservationScene(src).text;
  assert.ok(date.includes("X · 日期（UTC） · "+(better==="lower"?"较早优先":"较晚优先")));
  assert.ok(date.includes("中值与区间 · 成本 · 越低越好"));
  const numeric=nativeObservationScene({...src,x:{...measure,label:"横值",better,reversed}}).text;
  assert.ok(numeric.includes("X · 横值 · "+(better==="lower"?"越低越好":"越高越好")));
 }
});
