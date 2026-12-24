import assert from "node:assert/strict";
import {test} from "node:test";
import {renderToStaticMarkup} from "react-dom/server";
import {bandPartialScaleNotice,bandProjection} from "../src/shared/charts/band-line";
import {readChartDocument,serializeChartDocument} from "../src/shared/charts/chart-document";
import type {BandLineChartSpec} from "../src/shared/charts/chart-spec";
import {createNativeChartTemplate} from "../src/shared/charts/native-chart-template";
import {projectNativeVisiblePublication} from "../src/shared/charts/native-visible-publication";
import {nativeObservationScene} from "../src/shared/charts/native-observation-svg";
import {nativeVectorPrintPages} from "../src/shared/charts/native-vector-pagination";
import {BandLineView} from "../src/app/builder/chart-library/band-line-view";

type Values=readonly [number,number|null,number|null,number|null,boolean?];
const full:Values[]=[[0,0,1,2],[1,1,2,3]],outside:Values=[2,null,null,1_000_000];
function sample(values:readonly Values[],xr=false,yr=false){
  const axis={label:"耗时",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:yr} as const;
  const raw:BandLineChartSpec={kind:"band-line",title:"合成",source:"合成",referenceUrl:"#",description:"同名重复观测",x:{...axis,label:"时刻",unit:"s",reversed:xr},measure:axis,
    rows:values.map(([x,low,value,high,breakBefore],i)=>({id:"b"+i,name:"同名",provider:"合成",x,low,value,high,...(breakBefore?{breakBefore}:{})}))};
  const doc=readChartDocument(JSON.stringify(raw));if(doc.spec.kind!=="band-line")throw Error("expected band-line");
  const s=doc.spec,wire=serializeChartDocument(doc),pub=JSON.stringify(projectNativeVisiblePublication(doc)),tpl=JSON.stringify(createNativeChartTemplate(doc));
  const p=bandProjection(s.rows,s.x.reversed,s.measure.reversed);
  const html=renderToStaticMarkup(<BandLineView spec={s}/>),sc=nativeObservationScene(s),print=nativeVectorPrintPages(sc).map(page=>page.markup).join("");
  assert.equal(serializeChartDocument(doc),wire);assert.equal(JSON.stringify(projectNativeVisiblePublication(doc)),pub);
  assert.equal(JSON.stringify(createNativeChartTemplate(doc)),tpl);assert.deepEqual(s.rows,raw.rows);
  const joined=(t:string)=>t.replace(/<[^>]*>/gu,"").replace(/\s/gu,"");
  const words=[html,sc.markup,print].map(joined);
  return {p,words,ink:[html,sc.markup,print],notice:bandPartialScaleNotice(p)};
}
test("unpaired extremes do not flatten actual medians/bands; full X and authored source order are retained",()=>{
  for(const xr of [false,true])for(const yr of [false,true]){
    const {p,notice,words,ink}=sample([outside,...full],xr,yr);
    assert.deepEqual(p.domain,{minX:0,maxX:2,minY:0,maxY:3});
    assert.deepEqual(p.lines.map(seg=>seg.map(v=>v.id)),[["b1","b2"]]);assert.equal(p.bands[0].length,2);
    assert.deepEqual(p.lines[0].map(v=>v.y),yr?[2/3,1/3]:[1/3,2/3]);
    assert.deepEqual(p.lines[0].map(v=>v.x),[+xr,.5]);
    assert.match(notice,/单侧界值/);
    for(const s of words){assert.ok(s.includes(notice));assert.match(s,/1,?000,?000/);}
    for(const s of ink){assert.ok(!s.includes('data-scale-value="1000000"'));assert.ok(s.includes('data-coordinate-tick="Y" data-scale-value="3"'));}
    const low=sample([[0,-1_000_000,0,null],[1,null,1,null]],xr,yr);
    assert.deepEqual(low.p.domain,{minX:0,maxX:1,minY:0,maxY:1});assert.equal(low.p.lines[0].length,2);
  }
});
test("two separate single bounds never become a band; valid isolated median and paired interval still draw independently",()=>{
  const none=sample([[7,3,null,null],[9,null,null,8]]);
  assert.equal(none.p.domain,null);assert.deepEqual([none.p.bands,none.p.lines],[[],[]]);
  for(const s of none.words){assert.ok(s.includes(none.notice));assert.ok(s.includes("只有单侧界值"));assert.ok(s.includes("3"));assert.ok(s.includes("8"));}
  for(const s of none.ink)assert.ok(!s.includes("data-coordinate-tick="));
  const mid=sample([[7,null,0,1_000_000]],false,true);
  assert.deepEqual(mid.p.domain,{minX:7,maxX:7,minY:0,maxY:0});
  assert.equal(mid.p.lines[0][0].y,.5);assert.equal(mid.p.bands.length,0);
  const pair=sample([[7,0,null,8,true]],true,true);
  assert.deepEqual(pair.p.domain,{minX:7,maxX:7,minY:0,maxY:8});
  assert.equal(pair.p.lines.length,0);assert.deepEqual(pair.p.bands[0][0],{id:"b0",x:.5,low:1,high:0});
  assert.equal(pair.notice,"");assert.equal(sample([[7,null,null,null]]).notice,"");
  assert.equal(sample([...full,[2,null,null,2]]).notice,"");assert.equal(sample(full).notice,"");
});
