import assert from "node:assert/strict";
import {test} from "node:test";
import {readChartSpec} from "../src/shared/charts/chart-spec";
import {isNativeObservationSpec,observationOrder,reindexObservations} from "../src/shared/charts/native-observation-order";
import {chartExamples} from "../src/app/builder/chart-library/examples";

const fields={histogram:"value",bullet:"target","area-bubble":"area","band-line":"value"};
test("new native charts keep stable ties, true zero and trailing nulls in both directions; undo order cannot revert an intervening value edit",()=>{
 const seen=new Set<string>();for(const example of chartExamples){const src=example.spec;if(!isNativeObservationSpec(src))continue;
 seen.add(src.kind);const key=fields[src.kind];const rows=[null,0,2,0,5,null].map((v,i)=>({...src.rows[0],id:"p"+i,name:"同名",provider:"合成",...(src.kind==="band-line"?{x:i,low:0,high:10}:{}),[key]:v}));
 const raw=JSON.stringify({...src,rows}),spec=readChartSpec(raw);if(!isNativeObservationSpec(spec))throw Error("wrong kind");
 assert.deepEqual(observationOrder(spec,key,false),[1,3,2,4,0,5]);assert.deepEqual(observationOrder(spec,key,true),[4,2,1,3,0,5]);assert.throws(()=>observationOrder(spec,"not-an-axis",false));
 const sorted=reindexObservations(spec,observationOrder(spec,key,true));
 const edited=readChartSpec(JSON.stringify({...sorted,rows:sorted.rows.map(r=>r.id==="p3"?{...r,[key]:7}:r)}));if(!isNativeObservationSpec(edited))throw Error("wrong kind");
 const indexes=new Map(edited.rows.map((r,i)=>[r.id,i]));const restored=reindexObservations(edited,spec.rows.map(r=>indexes.get(r.id)!));
 assert.deepEqual(restored.rows.map(r=>[r.id,Reflect.get(r,key)]),[["p0",null],["p1",0],["p2",2],["p3",7],["p4",5],["p5",null]]);
 assert.equal(Reflect.get(spec.rows[3],key),0);assert.deepEqual(spec.rows.map(r=>r.id),["p0","p1","p2","p3","p4","p5"]);
 for(const bad of [[0],[0,0,2,3,4,5],[0,1,2,3,4,6],[0,1,2,3,4,4.5]])assert.throws(()=>reindexObservations(spec,bad));
 const sparse=new Array<number>(6);for(let i=1;i<6;i++)sparse[i]=i-1;assert.throws(()=>reindexObservations(spec,sparse));
 }
 assert.deepEqual([...seen].sort(),Object.keys(fields).sort());
});
