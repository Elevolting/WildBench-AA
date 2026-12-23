import assert from "node:assert/strict";
import {test} from "node:test";
import {readChartDocument} from "../src/shared/charts/chart-document";
import {projectNativeVisiblePublication as project,readNativeVisiblePublication as read,nativeVisibleBody as bytes} from "../src/shared/charts/native-visible-publication";
const kinds=["histogram","bullet","area-bubble","band-line"] as const;
type Kind=typeof kinds[number];
const hd={title:"PRIVATE_HIDDEN_TITLE",description:"PRIVATE_SUBTITLE",source:"PRIVATE_SOURCE",referenceUrl:"https://example.invalid/PRIVATE_URL"};
const a={label:"耗时",unit:"ms",scale:"linear",format:"number",better:"lower",reversed:true,comparisonGroup:"PRIVATE_AXIS_GROUP",componentOf:"PRIVATE_COMPONENT",role:"uncertainty"};
const ya={...a,label:"得分",unit:"分",better:"higher",reversed:false};
const sa={...ya,label:"计数",unit:"项"};
const nm={name:"同名",provider:"合成"};
const rows=(r:object[])=>r.map((v,i)=>({id:"PRIVATE_ROW_"+i,...nm,...v}));
function src(k:Kind){
 const s=k==="histogram"?{measure:a,edges:[-2,0,3],rows:rows([-999123,-2,0,3,888123,null].map(value=>({value,name:"PRIVATE_HIST_NAME",provider:"PRIVATE_HIST_PROVIDER"})))}:
 k==="bullet"?{measure:a,bands:[{low:0,high:4,label:"起步"},{low:4,high:10,label:"进阶"}],rows:rows([{actual:0,target:null},{actual:null,target:0},{actual:-1,target:13}])}:
 k==="area-bubble"?{x:a,y:ya,measure:sa,rows:rows([...[1,4,0,null].map(area=>({x:0,y:2,area})),{x:null,y:0,area:4}])}:
 {x:{...a,label:"日期",unit:"UTC",format:"date"},measure:ya,rows:rows([{x:3000,low:-1,value:null,high:2},{x:1000,low:0,value:0,high:0},{x:2000,low:0,value:1,high:null},{x:4000,low:1,value:1,high:1,breakBefore:true}])};
 return readChartDocument(JSON.stringify({...hd,kind:k,...s}));
}
test("canonical visible bytes isolate four private source revisions and retain presentation-independent axes",()=>{
 for(const k of kinds){
   const source=src(k),original=JSON.stringify(source),snap=project(source),body=bytes(snap);
   assert.deepEqual(Object.keys(snap).sort(),["chart","kind","schema"]);
   assert.equal(snap.schema,4);assert.equal(snap.kind,"chart");assert.equal(snap.chart.kind,k);
   assert.doesNotMatch(body,/PRIVATE_|888123|999123|http|comparisonGroup|componentOf|"role"|"id"|"source"|"title"|"appearance"/);
   assert.ok(!body.endsWith("\n"));assert.equal(body,JSON.stringify(snap));
   const permuted=Object.fromEntries(Object.entries(snap).reverse());
   assert.equal(bytes(read(permuted)),body);
   const s=snap.chart,m=k==="area-bubble"||k==="band-line"?("x" in s?s.x:s.measure):s.measure;
   assert.deepEqual(Object.keys(m).sort(),["better","format","label","reversed","scale","unit"]);
   assert.equal(m.reversed,true);assert.equal(m.better,"lower");assert.equal(m.unit,k==="band-line"?"UTC":"ms");
   assert.equal(s.measure.unit,k==="band-line"?"分":k==="area-bubble"?"项":"ms");
   s.measure.label="改的是投影";assert.equal(JSON.stringify(source),original);assert.equal(bytes(project(source)),body);
 }
});
test("histogram publishes only exact bin edges and counts; copy data changes without moving A bytes",()=>{
 const a=src("histogram"),b=structuredClone(a);if(b.spec.kind!=="histogram")throw Error();
 const old=project(a);if(old.chart.kind!=="histogram")throw Error();
 assert.deepEqual({...old.chart,measure:undefined},{kind:"histogram",measure:undefined,edges:[-2,0,3],counts:[1,2],below:1,above:1,missing:1,total:6});
 b.spec.rows[3].value=-1;const altered=project(b);if(altered.chart.kind!=="histogram")throw Error();
 assert.deepEqual(altered.chart.counts,[2,1]);assert.deepEqual(old.chart.counts,[1,2]);assert.deepEqual(a.spec.kind==="histogram"&&a.spec.rows[3].value,3);
});
test("duplicate names remain independent; out-of-range target, zero, partial and gaps retain raw meaning/order",()=>{
 const b=project(src("bullet")).chart,a=project(src("area-bubble")).chart,l=project(src("band-line")).chart;
 if(b.kind!=="bullet"||a.kind!=="area-bubble"||l.kind!=="band-line")throw Error();
 assert.deepEqual(b.bands,[{low:0,high:4,label:"起步"},{low:4,high:10,label:"进阶"}]);
 assert.deepEqual(b.rows,[{...nm,actual:0,target:null},{...nm,actual:null,target:0},{...nm,actual:-1,target:13}]);
 assert.deepEqual(a.rows,[[0,2,1],[0,2,4],[0,2,0],[0,2,null],[null,0,4]].map(([x,y,area])=>({...nm,x,y,area})));
 assert.deepEqual(l.rows,[[3000,-1,null,2,false],[1000,0,0,0,false],[2000,0,1,null,false],[4000,1,1,1,true]].map(([x,low,value,high,breakBefore])=>({...nm,x,low,value,high,breakBefore})));
});
test("unexpected keys and contradictory/excessive counts are rejected, not normalized away",()=>{
 const base=project(src("histogram")),old=JSON.stringify(base),s=base.chart;if(s.kind!=="histogram")throw Error();
 for(const patch of [{counts:[2,2]},{counts:[1]},{counts:[1.25,1.75]},{counts:[1,-1.5]}, {above:501},{missing:"1"},{edges:[-2,-2,3]},{rows:[]},{id:"secret"},{total:0},{measure:{...s.measure,role:"score"}},{measure:{...s.measure,reversed:undefined}}]){
  assert.throws(()=>read({...base,chart:{...s,...patch}}));
 }
 assert.throws(()=>read({...base,downloadedAt:"now"}));assert.equal(JSON.stringify(base),old);
 const b=project(src("bullet")),a=project(src("area-bubble")),l=project(src("band-line"));
 const bc=b.chart,ac=a.chart,lc=l.chart;
 if(bc.kind!=="bullet"||ac.kind!=="area-bubble"||lc.kind!=="band-line")throw Error();
 assert.throws(()=>read({...b,chart:{...bc,bands:[{low:0,high:4,label:"段",hidden:true}]}}));
 for(const row of [{...bc.rows[0],id:"forbidden"},{...bc.rows[0],name:"test@example.invalid"},{...bc.rows[0],provider:"https://example.invalid/hidden"},{...bc.rows[0],actual:"0"}])assert.throws(()=>read({...b,chart:{...bc,rows:[row]}}));
 assert.throws(()=>read({...a,chart:{...ac,rows:[{...ac.rows[0],area:-1}]}}));
 assert.throws(()=>read({...l,chart:{...lc,rows:[lc.rows[0],lc.rows[0]]}}));
 assert.throws(()=>read({...l,chart:{...lc,rows:[{...lc.rows[0],breakBefore:null}]}}));
});
