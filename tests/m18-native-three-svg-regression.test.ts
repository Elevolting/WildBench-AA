import assert from "node:assert/strict";
import {test} from "node:test";
import {readChartSpec} from "../src/shared/charts/chart-spec";
import {nativeObservationScene} from "../src/shared/charts/native-observation-svg";
import {histogramNativeSvg} from "../src/shared/charts/histogram-native-svg";
const about={title:"甲＆乙 <审>",description:"隐藏副题",source:"合成来源",referenceUrl:"https://example.invalid/only-text"};
const m={label:"时长",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:false};
const id=(n:number)=>({id:"private-observation-"+n,name:"同名",provider:"合成"});
function scene(raw:object,hidden=false){const spec=readChartSpec(JSON.stringify({...about,...raw}));if(spec.kind!=="bullet"&&spec.kind!=="area-bubble"&&spec.kind!=="band-line")throw Error("wrong kind");
 const s=nativeObservationScene(spec,{paper:"#ffffff",text:"#111111",grid:"#cccccc",accent:"#123456",showTitle:!hidden,showSubtitle:!hidden,showSource:!hidden}),svg=histogramNativeSvg(s,[]);
 assert.deepEqual(s.safeBreaks,[...new Set(s.safeBreaks)].sort((a,b)=>a-b));assert.equal(s.safeBreaks.at(-1),s.height);assert.doesNotMatch(svg,/private-observation-|<image\b|<foreignObject\b|\shref=/);
 if(hidden)assert.doesNotMatch(svg,/隐藏副题|合成来源|example.invalid|&lt;审&gt;/);else assert.ok(svg.includes("甲＆乙 &lt;审&gt;"));return {s,svg};
}
test("native bullet vector preserves role-specific missing markers, explicit zero and reversed out-of-band target",()=>{
 const raw={kind:"bullet",measure:{...m,reversed:true},bands:[{low:0,high:5,label:"背景"}],rows:[{...id(0),actual:0,target:null},{...id(1),actual:null,target:0},{...id(2),actual:-2,target:25}]};
 const {s,svg}=scene(raw);assert.ok(s.text.includes("左 → 右：25 → -2"));assert.ok(s.text.includes("实际 0 · 目标 缺测"));assert.ok(s.text.includes("实际 缺测 · 目标 0"));assert.ok(s.text.includes("实际 -2 · 目标 25"));assert.equal((svg.match(/<circle /g)||[]).length,1);assert.equal((svg.match(/h8" stroke="#111111"/g)||[]).length,2);scene(raw,true);
});
test("native bubble SVG scales area not radius, leaves zero a cross, retains original rows with missing positions and no source IDs",()=>{
 const raw={kind:"area-bubble",x:m,y:{...m,label:"质量",unit:"分"},measure:{...m,label:"面积",unit:"项"},rows:[{...id(0),x:0,y:0,area:1},{...id(1),x:0,y:0,area:4},{...id(2),x:1,y:1,area:0},{...id(3),x:null,y:3,area:9}]};
 const {s,svg}=scene(raw);const cs=[...svg.matchAll(/<circle cx="([^"]+)" cy="([^"]+)" r="([^"]+)"/g)];assert.equal(cs.length,2);assert.equal(cs[0][1],cs[1][1]);assert.equal(cs[0][2],cs[1][2]);assert.equal((+cs[0][3]/+cs[1][3])**2,4);assert.equal((svg.match(/v8" fill="none"/g)||[]).length,1);assert.ok(s.text.includes("X 缺测 · Y 3 · 面积 9"));assert.ok(s.text.includes("全部 4 · 已绘 3 · 缺项未绘 1"));scene(raw,true);
});
test("native band SVG independently breaks median and ranges and keeps source entry order",()=>{
 const a=[{...id(0),x:0,low:0,value:0,high:0},{...id(1),x:1,low:0,value:1,high:2},{...id(2),x:2,low:0,value:null,high:3},{...id(3),x:3,low:null,value:1,high:2,breakBefore:true}];
 const {s,svg}=scene({kind:"band-line",x:m,measure:m,rows:[a[3],a[1],a[2],a[0]]});assert.equal((svg.match(/<polygon /g)||[]).length,1);assert.equal((svg.match(/<polyline /g)||[]).length,1);assert.equal((svg.match(/r="3" fill=/g)||[]).length,3);assert.ok(s.text.includes("中值连续段 2 · 区间连续段 1"));assert.ok(s.text.indexOf("X 3 · 下界 缺测")<s.text.indexOf("X 1 · 下界 0"));assert.ok(s.text.includes("此前断开：是"));
});
