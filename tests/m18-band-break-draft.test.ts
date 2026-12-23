import assert from "node:assert/strict";
import {test} from "node:test";
import {bandBreakDraft} from "../src/app/builder/chart-library/band-break-draft";
import {bandLineExample} from "../src/app/builder/chart-library/band-line-example";
import {editNativeObservationCell} from "../src/shared/charts/native-observation-edit";
import {readChartSpec,type BandLineChartSpec} from "../src/shared/charts/chart-spec";

function sample():BandLineChartSpec{
  const s=structuredClone(bandLineExample.spec);if(s.kind!=="band-line")throw Error("band fixture");
  s.rows=s.rows.slice(0,3).map((r,i)=>({...r,name:"同名",id:["none","no","yes"][i]}));
  s.rows[1].breakBefore=false;s.rows[2].breakBefore=true;return s;
}
const bytes=(s:BandLineChartSpec)=>JSON.stringify(readChartSpec(JSON.stringify(s)));
function change(s:BandLineChartSpec,active:(id:string)=>boolean|null,id:string,v:boolean):BandLineChartSpec{
  const off=active(id);if(off===null)return s;
  const n=editNativeObservationCell(s,"band-line",id,"breakBefore",v,off);
  if(n.kind!=="band-line")throw Error("wrong kind");return n;
}
test("ordinary band checkbox round trips preserve explicit false versus omission by ID, including author reordering",()=>{
  const s=sample(),memory=bandBreakDraft(s.rows),view=memory.capture();
  for(const r of s.rows){
    const original=r.breakBefore===true,flip=change(s,view,r.id,!original);
    const reordered={...flip,rows:[...flip.rows].reverse()};const restored=change(reordered,view,r.id,original);
    assert.equal(bytes({...restored,rows:[...restored.rows].reverse()}),bytes(s));
    if(r.id==="yes")assert.equal(flip.rows[2].breakBefore,undefined); // keep the established one-change meaning
  }
});
test("a fresh sixth/seventh TSV field or explicit advanced JSON edit is the source; a view round trip is not an edit",()=>{
  const s=sample(),memory=bandBreakDraft(s.rows),old=memory.capture();
  const additions=[{id:"new-6"},{id:"new-7",breakBefore:false}];
  memory.paste(s.rows,additions,true);assert.equal(old("new-6"),false);assert.equal(old("new-7"),true);
  const on=[...s.rows,...additions].map(r=>({...r,breakBefore:true}));
  memory.leaveVisual();assert.equal(old("no"),null);
  memory.readJson(on,on);let active=memory.capture();
  assert.deepEqual(["none","no","yes","new-6","new-7"].map(active),[false,true,false,false,true]);
  const explicit=[{id:"none",breakBefore:false},{id:"no"},{id:"new-7",breakBefore:true}];
  memory.readJson(on,explicit);assert.equal(active("no"),null);active=memory.capture();
  assert.deepEqual(["none","no","new-7"].map(active),[true,false,true]);
  memory.paste(explicit,[{id:"no",breakBefore:false},{id:"none"}],false);
  assert.equal(active("no"),null);assert.equal(memory.capture()("no"),true);assert.equal(memory.capture()("none"),false);
});
