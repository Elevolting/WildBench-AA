import assert from "node:assert/strict";
import {test} from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { nativeEditorColumns, editNativeObservationCell } from "../src/shared/charts/native-observation-edit";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { isNativeObservationSpec, reindexObservations, type NativeObservationKind } from "../src/shared/charts/native-observation-order";
import { NativeObservationCells, NativeObservationHeaders } from "../src/app/builder/chart-library/native-observation-cells";

const measure={label:"耗时",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:false};
function fixture(kind:NativeObservationKind) {
 const data=kind==="area-bubble"?{x:0,y:1,area:0}:kind==="band-line"?{low:0,value:1,high:2}:kind==="bullet"?{actual:0,target:null}:{value:null};
 const base={title:"编辑",description:"轴",source:"合成",referenceUrl:"#",kind,measure};
 const rows=["r-a","r-b"].map((id,i)=>({name:"同名",provider:"同厂",id,...data,...(kind==="band-line"?{x:i*86400000}:{})}));
 const spec=readChartSpec(JSON.stringify({...base,rows,...(kind==="area-bubble"?{x:measure,y:measure}:kind==="band-line"?{x:{...measure,label:"日期",format:"date",unit:"UTC"}}:kind==="bullet"?{bands:[{low:0,high:4,label:"段"}]}:{edges:[0,2,5]})}));
 if(!isNativeObservationSpec(spec))throw new Error("unexpected kind");return spec;
}
test("four native table headers and ordinary row aria labels retain exact field naming and order",()=>{
 const expected={histogram:["原观测值"],bullet:["实际值","目标值"],"area-bubble":["X 值","Y 值","面积量"],"band-line":["X 值","下界","中值","上界","此前断开"]} as const;
 for(const [kind,labels] of Object.entries(expected)){
  const spec=fixture(kind as NativeObservationKind),columns=nativeEditorColumns(spec);
  const html=renderToStaticMarkup(<table><thead><tr><NativeObservationHeaders spec={spec} columns={columns}/></tr></thead><tbody><tr>
    <NativeObservationCells spec={spec} index={1} columns={columns} setDraft={()=>{throw new Error("no write");}}/>
  </tr></tbody></table>);
  assert.deepEqual([...html.matchAll(/aria-label="([^"]+)"/g)].map(m=>m[1]),labels.map(s=>"第 2 行"+s));
  const headers=[...html.matchAll(/<th\b([^>]*)>([^<]*)<\/th>/g)].map(([,attrs,text])=>({text,attrs:attrs.trim().split(/\s+/).sort()}));
  const wanted=columns.map(({heading})=>({text:heading,attrs:['scope="col"']}));
  if(kind==="band-line")wanted.push({text:"此前断开",attrs:['data-break-before-heading="true"','scope="col"']});
  assert.equal(headers.length,labels.length);
  assert.deepEqual(headers,wanted);
  assert.equal((html.match(/\sdata-break-before-heading(?=[\s=>])/g)||[]).length,kind==="band-line"?1:0);
  assert.equal(html.includes('placeholder="YYYY-MM-DD、ISO 时间或毫秒（UTC）"'),kind==="band-line");
 }
});
test("draft cell edits bind stable IDs across sort; missing/zero differ, date input and stale or wrong kind never retarget",()=>{
 const bullet=fixture("bullet"),sorted=reindexObservations(bullet,[1,0]);const changed=editNativeObservationCell(sorted,"bullet","r-a","actual",null);
 if(changed.kind!=="bullet")throw new Error("wrong kind");
 assert.deepEqual(changed.rows.map(r=>[r.id,r.actual,r.target]),[["r-b",0,null],["r-a",null,null]]);
 for(const [kind,id,key,v] of [["histogram","r-a","value",1],["bullet","r-missing","actual",7],["bullet","r-a","area",5],["bullet","r-a","actual",true]] as const)
  assert.equal(editNativeObservationCell(sorted,kind,id,key,v),sorted);
 const band=fixture("band-line"),flag=editNativeObservationCell(band,"band-line","r-b","breakBefore",true);
 if(flag.kind!=="band-line")throw new Error("wrong kind");
 assert.equal(flag.rows[0].breakBefore,undefined);assert.equal(flag.rows[1].breakBefore,true);
 const cleared=editNativeObservationCell(flag,"band-line","r-b","x",null);if(cleared.kind!=="band-line")throw new Error("wrong kind");
 assert.ok(Number.isNaN(cleared.rows[1].x));assert.equal(cleared.rows[0].x,0);
});
