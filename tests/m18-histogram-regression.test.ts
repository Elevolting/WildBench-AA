import assert from "node:assert/strict";
import { test } from "node:test";
import { histogramCounts, readHistogramEdges } from "../src/shared/charts/histogram";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";

const edges = [-2, 0, 1, 9];
const values = [-3, -2, -Number.MIN_VALUE, 0, 0, 0.9999999999999999, 1, 8.99, 9, 10, null];
function spec(raw: readonly (number | null)[] = values) {
  return {kind:"histogram", title:"合成 · 自定义直方图", description:"测试样例", source:"合成", referenceUrl:"#",
    measure:{label:"时长",unit:"ms",format:"number",better:"lower",scale:"linear",reversed:false}, edges:[...edges],
    rows:raw.map((value,i)=>({id:`h-r${i+1}`,name:"同名",provider:"合成",value}))};
}
function counts(e:readonly number[], v:readonly (number|null)[]) {return histogramCounts(e,v).bins.map(b=>b.count);}
test("inclusive final edge, interior edges, zeros, missing and out-of-range are each accounted for once",()=>{
  const e=Object.freeze([...edges]),v=Object.freeze([...values]);const r=histogramCounts(e,v);
  assert.deepEqual(r.bins,[{low:-2,high:0,count:2,closedRight:false},{low:0,high:1,count:3,closedRight:false},{low:1,high:9,count:3,closedRight:true}]);
  assert.deepEqual([r.below,r.above,r.missing,r.total],[1,1,1,v.length]);
  assert.equal(r.bins.reduce((n,b)=>n+b.count,0)+r.below+r.above+r.missing,r.total);
  assert.deepEqual(counts([0,1,2],[null,0,1,1,2,3]),[1,3]);assert.deepEqual(counts([0,1],[0,1]),[2]);
  assert.deepEqual(counts([-2,0,1],[null,null]),[0,0]);assert.deepEqual(counts([-2,0,1],[]),[0,0]);
});
test("adjacent representable edges are compared before display formatting",()=>{
  const a=1,b=1+Number.EPSILON,c=1+2*Number.EPSILON;
  assert.deepEqual(readHistogramEdges([a,b,c]),[a,b,c]);assert.deepEqual(counts([a,b,c],[a,b,c]),[1,2]);
});
test("invalid manual boundaries reject without silent sorting, deduplication or coercion",()=>{
  for(const bad of [null,"0,1",[],[0],[0,0],[2,1],[0,"1"],[0,null],[0,Infinity],[NaN,1],[0,1e15+1],Array.from({length:66},(_,i)=>i)]) assert.throws(()=>readHistogramEdges(bad));
  assert.deepEqual(readHistogramEdges([-1e15,0,1e15]),[-1e15,0,1e15]);assert.equal(readHistogramEdges(Array.from({length:65},(_,i)=>i)).length,65);
});
test("native document roundtrip keeps raw observations, irregular boundaries, stable IDs, author text, units and style",()=>{
  const raw=spec(),before=JSON.stringify(raw);const doc=readChartDocument(JSON.stringify({...raw,libraryAppearance:{theme:"dark",paletteMode:"distinct",labelPosition:"auto"}}));
  const reopened=readChartDocument(serializeChartDocument(doc));assert.deepEqual(reopened,doc);
  if(reopened.spec.kind!=="histogram") throw Error("wrong native kind");assert.deepEqual(reopened.spec.edges,edges);assert.deepEqual(reopened.spec.rows,raw.rows);
  assert.equal(reopened.spec.measure.unit,"ms");assert.equal(reopened.spec.description,raw.description);assert.equal(reopened.appearance.theme,"dark");assert.equal(reopened.appearance.paletteMode,"distinct");
  assert.deepEqual(counts(reopened.spec.edges,reopened.spec.rows.map(r=>r.value)),[2,3,3]);assert.equal(JSON.stringify(raw),before);
});
test("same-name row reorder and single edit associate by identity, not bin/roster index",()=>{
  const raw=spec([0,1,null]),before=JSON.stringify(raw),changed=structuredClone(raw);changed.rows=[changed.rows[2],changed.rows[0],changed.rows[1]];changed.rows.find(r=>r.id==="h-r1")!.value=-1;
  const actual=readChartSpec(JSON.stringify(changed));if(actual.kind!=="histogram") throw Error("wrong native kind");
  assert.deepEqual(actual.rows.map(r=>[r.id,r.value]),[["h-r3",null],["h-r1",-1],["h-r2",1]]);assert.deepEqual(counts(actual.edges,actual.rows.map(r=>r.value)),[1,0,1]);assert.equal(JSON.stringify(raw),before);
});
test("malformed or duplicate histogram row identity/data must not import a different document",()=>{
  const raw=spec([0,null]);for(const altered of [{...raw,rows:raw.rows.map(r=>({...r,id:"same"}))},{...raw,rows:raw.rows.map(r=>({name:r.name,provider:r.provider,value:r.value}))},{...raw,rows:raw.rows.map(r=>({...r,value:"0"}))},{...raw,rows:raw.rows.map(r=>({id:r.id,name:r.name,provider:r.provider}))},{...raw,edges:[1,1,2]}]) assert.throws(()=>readChartDocument(JSON.stringify(altered)));
});
