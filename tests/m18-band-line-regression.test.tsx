import assert from "node:assert/strict";
import {test} from "node:test";
import {renderToStaticMarkup} from "react-dom/server";
import {bandProjection} from "../src/shared/charts/band-line";
import {bandLineExample} from "../src/app/builder/chart-library/band-line-example";
import {BandLineView} from "../src/app/builder/chart-library/band-line-view";
import {readChartDocument,serializeChartDocument} from "../src/shared/charts/chart-document";
import {bandColumns,bandUtcColumns,parseObservationTable} from "../src/shared/charts/native-observation-table";

const seq=([[0,0,0],[0,null,2],[1,2,null],[null,3,4],[4,4,4],[null,null,null],[-1,0,1]] as const).map(([low,value,high],x)=>({id:"r"+x,name:"同名",provider:"合成",x,low,value,high,...(x===4?{breakBefore:true}:{})}));
const rows=[seq[4],seq[2],seq[6],seq[0],seq[5],seq[3],seq[1]];
const ids=(parts:{id:string}[][])=>parts.map(part=>part.map(a=>a.id));
test("isolated missing median does not sever the band; missing boundary does not sever the median; explicit break affects both",()=>{
 const before=JSON.stringify(rows);for(const xr of [false,true])for(const yr of [false,true]){const p=bandProjection(rows,xr,yr);
 assert.deepEqual(ids(p.lines),[["r0"],["r2","r3"],["r4"],["r6"]]);assert.deepEqual(ids(p.bands),[["r0","r1"],["r4"],["r6"]]);assert.deepEqual(p.sorted.map(r=>r.id),seq.map(r=>r.id));
 assert.deepEqual(p.domain,{minX:0,maxX:6,minY:-1,maxY:4});assert.equal(p.lines[0][0].x,+xr);assert.equal(p.lines[0][0].y,yr?.8:.2);}
 assert.equal(JSON.stringify(rows),before);assert.equal(bandProjection([seq[5]],false,false).domain,null);
});
test("native roundtrip keeps author order, original endpoint values, explicit break and raw zero; SVG contains no bridge across gaps",()=>{
 const raw={...bandLineExample.spec,rows},doc=readChartDocument(JSON.stringify(raw)),again=readChartDocument(serializeChartDocument(doc));assert.deepEqual(again,doc);if(again.spec.kind!=="band-line")throw Error("wrong kind");assert.deepEqual(again.spec.rows,rows);
 const html=renderToStaticMarkup(<BandLineView spec={again.spec}/>);assert.ok(html.includes("7 条原观测 · 中值连续段 4 · 区间连续段 3"));assert.equal((html.match(/<polyline /g)||[]).length,1);assert.equal((html.match(/<polygon /g)||[]).length,1);assert.equal((html.match(/<path data-band=/g)||[]).length,2);
 assert.deepEqual([...html.matchAll(/data-observation="([^"]+)"/g)].map(m=>m[1]),["r0","r2","r3","r4","r6"]);
 for(const bad of [[seq[1],{...seq[2],x:1}],[{...seq[0],value:null,low:1,high:0}],[{...seq[0],value:2,low:null,high:1}],[{...seq[0],value:-1,low:0,high:null}],[{...seq[2],breakBefore:"yes"}]])assert.throws(()=>readChartDocument(JSON.stringify({...raw,rows:bad})));
});
test("band paste keeps positional X mandatory, a valid zero and distinct partial nulls; UTC dates do not silently roll over",()=>{
 const line=(x:string)=>"同名\t合成\t"+x+"\t-2\t0\t";assert.deepEqual(parseObservationTable(line("0"),bandColumns)[0].values,[0,-2,0,null]);assert.throws(()=>parseObservationTable(line(""),bandColumns));
 assert.deepEqual(parseObservationTable(line("2024-02-29"),bandUtcColumns)[0].values,[Date.UTC(2024,1,29),-2,0,null]);assert.throws(()=>parseObservationTable(line("2023-02-29"),bandUtcColumns));
});
