import assert from "node:assert/strict";
import test from "node:test";
import {bandXDisplay,bandXAxisLabel} from "../src/shared/charts/band-x-display";
import {nativeObservationScene} from "../src/shared/charts/native-observation-svg";
import type {BandLineChartSpec,ChartMeasure,ValueFormat} from "../src/shared/charts/chart-spec";

const y:ChartMeasure={label:"分",format:"number",scale:"linear",better:"lower",reversed:false};
const first=Date.UTC(2026,0,1), last=Date.UTC(2026,0,6), afternoon=Date.UTC(2026,0,6,13,4,5,23);
function chosen(format:ValueFormat,xs:number[],reversed=false,unit?:string):BandLineChartSpec {
 return {kind:"band-line",title:"合成",description:"合成",source:"合成",referenceUrl:"#",
  x:{...y,label:"日期",format,unit,reversed,better:"higher"},measure:y,
  rows:xs.map((x,i)=>({id:"hidden-"+i,name:"同名",provider:"合成",x,low:i-1,value:i,high:i+1,breakBefore:i===1}))};
}
function texts(spec:BandLineChartSpec):string[]{
 return [...nativeObservationScene(spec).markup.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map(m=>m[1]);
}
test("UTC midnight rows and reversed endpoints are complete individual text nodes, not split date tokens",()=>{
 const s=chosen("date",[last,first],true,"UTC"),before=JSON.stringify(s),ts=texts(s);
 assert.ok(ts.includes("X · 日期（UTC） · 较晚优先"));assert.ok(ts.includes("中值与区间 · 分 · 越低越好"));
 assert.ok(ts.includes("X 左端（UTC）：2026-01-06"));assert.ok(ts.includes("X 右端（UTC）：2026-01-01"));
 assert.deepEqual(ts.filter(t=>t.startsWith("X（UTC）：")),["X（UTC）：2026-01-06","X（UTC）：2026-01-01"]);
 assert.ok(ts.every(t=>!t.includes("T00:00:00.000Z")));assert.equal(JSON.stringify(s),before);
 const day=bandXDisplay(first,"date");assert.equal(day.kind,"utc");
 if(day.kind==="utc"){assert.equal(day.iso,"2026-01-01T00:00:00.000Z");assert.equal(day.clock,"");}
});
test("non-midnight keeps all milliseconds on one line, sub-ms stays exact, extended years are not sliced at 10",()=>{
 const stamp="2026-01-06T13:04:05.023Z",s=chosen("date",[afternoon,0.125],false,"原登记"),ts=texts(s);
 const start=ts.findIndex(t=>t.startsWith("X · ")), end=ts.findIndex(t=>t.startsWith("中值与区间 · "));
 assert.ok(start>=0 && end>start);
 assert.equal(ts.slice(start,end).join(""),"X · 日期（原登记） · 显示 UTC · 日期值按 UTC 毫秒时间戳显示；登记单位未核实，不换算。 · 较晚优先");
 assert.ok(ts.includes("X 左端（UTC）：0.125 ms UTC"));assert.ok(ts.includes("X 右端（UTC）："+stamp));
 assert.deepEqual(ts.filter(t=>t.startsWith("X（UTC）：")),["X（UTC）："+stamp,"X（UTC）：0.125 ms UTC"]);
 const d=bandXDisplay(afternoon,"date");assert.equal(d.kind,"utc");
 if(d.kind==="utc"){assert.equal(d.day,"2026-01-06");assert.equal(d.clock,"T13:04:05.023Z");assert.equal(d.text,stamp);}
 assert.deepEqual(bandXDisplay(-0.25,"date"),{kind:"scalar",text:"-0.25 ms UTC"});
 assert.equal(bandXDisplay(Date.parse("+010000-01-01T00:00:00.000Z"),"date").text,"+010000-01-01");
 assert.equal(bandXAxisLabel({...s.x,unit:undefined}),"日期 · 显示 UTC");
});
test("a reversed numeric X remains numeric, in original row order, with its own independent preference",()=>{
 const s=chosen("number",[-2.5,1.25],true,"秒");const ts=texts(s);
 assert.ok(ts.includes("X · 日期（秒） · 越高越好"));assert.ok(ts.includes("X 左 → 右：1.25 → -2.5"));
 assert.ok(ts.every(t=>!t.includes("UTC")));assert.ok(ts.some(t=>t.startsWith("X -2.5 · 下界 -1 · 中值 0")));
 assert.ok(ts.some(t=>t.startsWith("X 1.25 · 下界 0 · 中值 1")));
});
