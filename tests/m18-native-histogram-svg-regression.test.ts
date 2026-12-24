import assert from "node:assert/strict";
import {test} from "node:test";
import {readChartSpec} from "../src/shared/charts/chart-spec";
import {nativeExactValue} from "../src/shared/charts/native-unit-display";
import {nativeVectorPrintPages} from "../src/shared/charts/native-vector-pagination";
import {histogramNativeScene,histogramNativeSvg} from "../src/shared/charts/histogram-native-svg";
const rows=[-3,-2,0,0,1,2,8,10,null].map((value,i)=>({id:"internal-only-"+i,name:"非输出原名",provider:"非输出厂商",value}));
const style={paper:"#172237",text:"#f7f9ff",accent:"#abc123",grid:"#445566",showTitle:true,showSubtitle:true,showSource:true};
const raw={kind:"histogram",title:"甲 & 乙 <校对>",description:"副题：小于 < 大于 > 与 &",source:"合成“说明”",referenceUrl:"https://example.invalid/source?x=1&y=2",rows,edges:[-2,0,1,9],measure:{label:"耗时",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:false}};
test("native histogram SVG encodes literal author copy and only intended text; hidden fields and all observation identifiers stay absent",()=>{
 const spec=readChartSpec(JSON.stringify(raw));if(spec.kind!=="histogram")throw Error("wrong kind");
 const native=histogramNativeSvg(histogramNativeScene(spec,style),[]);assert.ok(native.includes("甲 &amp; 乙 &lt;校对&gt;"));assert.ok(native.includes("小于 &lt; 大于 &gt; 与 &amp;"));assert.ok(native.includes("x=1&amp;y=2"));assert.ok(native.includes("耗时（ms）"));assert.ok(native.includes('fill="#abc123"'));
 const hidden=histogramNativeSvg(histogramNativeScene(spec,{...style,showTitle:false,showSubtitle:false,showSource:false}),[]);
 for(const token of ["校对","副题","example.invalid","合成“说明”"])assert.ok(!hidden.includes(token));
 for(const svg of [native,hidden]){assert.doesNotMatch(svg,/\s(?:href|xlink:href|id)=|<(?:image|foreignObject)\b|internal-only-|非输出原名|非输出厂商/);assert.ok(svg.includes("全部 9 · 箱内 6 · 小于首界 1 · 大于末界 1 · 缺测 1"));}
});
test("native vector bars and tabular endpoints mirror without corrupting unequal bin frequency or clipping text anchors",()=>{
 for(const reversed of [false,true]){const spec=readChartSpec(JSON.stringify({...raw,measure:{...raw.measure,reversed}}));if(spec.kind!=="histogram")throw Error("wrong kind");
 const scene=histogramNativeScene(spec,style),svg=histogramNativeSvg(scene,[]),bins=[...svg.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g)].map(m=>({x:+m[1],area:+m[3]*+m[4]}));assert.equal(bins.length,3);assert.ok(Math.abs(bins[0].area/bins[1].area-.5)<1e-12);assert.ok(Math.abs(bins[2].area/bins[1].area-1.5)<1e-12);assert.equal(bins[0].x>bins[2].x,reversed);
 const order=[...svg.matchAll(/<text [^>]*>(\[[^<]+)<\/text>/g)].map(m=>m[1]);assert.deepEqual(order,reversed?["[1, 9]","[0, 1)","[-2, 0)"]:["[-2, 0)","[0, 1)","[1, 9]"]);
 for(const t of svg.matchAll(/<text x="([^"]+)" y="([^"]+)" font-size="([^"]+)"/g)){assert.ok(+t[1]>=0&&+t[1]<scene.width);assert.ok(+t[2] >=+t[3] && +t[2]<scene.height);}
 }
});

test("native histogram row rules stay outside the preceding descent and following glyph ascent",()=>{
 const spec=readChartSpec(JSON.stringify(raw));if(spec.kind!=="histogram")throw Error("wrong kind");
 const svg=histogramNativeSvg(histogramNativeScene(spec,style),[]);
 const baselines=[...svg.matchAll(/<text x="42" y="([^"]+)" font-size="([^"]+)"[^>]*>/g)].map(m=>({y:+m[1],size:+m[2]}));
 const rules=[...svg.matchAll(/<line x1="42" y1="([^"]+)" x2="1098" y2="[^"]+"/g)].map(m=>+m[1]);
 assert.equal(rules.length,4);
 for(const rule of rules){
  const before=baselines.filter(t=>t.y<rule).at(-1),after=baselines.find(t=>t.y>rule);
  assert.ok(before&&rule-before.y>=10,"previous glyph descent clear");
  assert.ok(after&&after.y-rule>=after.size+1,"following glyph ascent clear");
 }
});

test("colliding fixed-scale histogram endpoints stay exact and separate; compact or already fitting labels and full bin details keep their spellings",()=>{
 for(const [lo,hi,collide] of [[-1e-100,1e-98,true],[Number.MIN_VALUE,1e15,true],[1e-43,1e-42,false],[-2,9,false]] as const)
 for(const [format,unit,mark] of [["number","ms",""],["percent","%","%"],["usd","USD/task","$"],["percent","s",""],["usd","EUR/task",""]] as const)
 for(const reversed of [false,true]){
   const spec=readChartSpec(JSON.stringify({...raw,edges:[lo,hi],rows:[lo,hi,null].map((value,i)=>({...rows[i],value})),measure:{...raw.measure,format,unit,reversed}}));
   if(spec.kind!=="histogram")throw Error("wrong kind");
   const before=JSON.stringify(spec),scene=histogramNativeScene(spec),order=reversed?[hi,lo]:[lo,hi];
   const ends=(m:string)=>[...m.matchAll(/<text x="(?:54\.4|1021\.6)"[^>]*>([^<]*)<\/text>/g)].map(t=>t[1]);
   const labels=ends(scene.markup);assert.equal(labels.length,2);
   assert.deepEqual(nativeVectorPrintPages(scene).flatMap(p=>ends(p.markup)),labels);
   for(const [i,label] of labels.entries()){
     assert.equal(Number(label.replace(/[$%,]/g,"")),order[i]);
     assert.equal(label.startsWith("$"),mark==="$");assert.equal(label.endsWith("%"),mark==="%");
     if(!collide||order[i]===1e15)assert.equal(label,nativeExactValue(order[i],spec.measure));
   }
   if(collide)assert.ok(labels.some(label=>label.includes("e-")));
   const row=scene.printIndex.atoms.find(a=>a.markup.includes(">["))!;
   const interval=[...row.markup.matchAll(/<text x="42"[^>]*>([^<]*)<\/text>/g)].map(t=>t[1]).join("");
   assert.equal(interval,"["+nativeExactValue(lo,spec.measure)+", "+nativeExactValue(hi,spec.measure)+"]");
   assert.ok(scene.text.includes("全部 3 · 箱内 2 · 小于首界 0 · 大于末界 0 · 缺测 1"));assert.equal(JSON.stringify(spec),before);
 }
});
