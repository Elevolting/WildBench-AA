import assert from "node:assert/strict";
import {test} from "node:test";
import {appendBlankNativeRow,pasteHistogramRows,pasteNativeTableRows} from "../src/shared/charts/native-observation-edit";
import {isNativeObservationSpec} from "../src/shared/charts/native-observation-order";
import {parseBandObservationTable} from "../src/shared/charts/native-observation-table";
import {chartExamples} from "../src/app/builder/chart-library/examples";
import {readChartSpec} from "../src/shared/charts/chart-spec";

test("new native rows use the supplied identity only, with original zero/null/unfinished-X semantics",()=>{
  for(const {spec} of chartExamples){
    if(!isNativeObservationSpec(spec))continue;
    const before=JSON.stringify(spec),draft=appendBlankNativeRow(spec,17,"provided-id"),row=draft.rows.at(-1);
    assert.equal(draft.kind,spec.kind);assert.deepEqual(draft.rows.slice(0,-1),spec.rows);assert.equal(draft.rows[0],spec.rows[0]);
    assert.equal(row?.id,"provided-id");assert.equal(row.name,(spec.kind==="histogram"?"观测 ":"记录 ")+17);assert.equal(row.provider,"未指定");
    if(draft.kind==="band-line"){assert.ok(Number.isNaN(draft.rows.at(-1)!.x));assert.deepEqual([draft.rows.at(-1)!.low,draft.rows.at(-1)!.value,draft.rows.at(-1)!.high],[null,null,null]);}
    if(draft.kind==="area-bubble"){const q=draft.rows.at(-1)!;assert.deepEqual([q.x,q.y,q.area],[null,null,null]);}
    if(draft.kind==="bullet"){const q=draft.rows.at(-1)!;assert.deepEqual([q.actual,q.target],[null,null]);}
    if(draft.kind==="histogram")assert.equal(draft.rows.at(-1)!.value,null);
    assert.equal(JSON.stringify(spec),before);
  }
});
test("accepted rows append or replace without minting IDs, sorting or dropping an explicitly false break",()=>{
  const lines="名称\t厂商\tX 值\t下界\t中值\t上界\t此前断开\n同名\t合成\t2\t0\t\t1\t否\n同名\t合成\t0\t-1\t0\t1\t是";
  const items=parseBandObservationTable(lines,false).map((r,i)=>({...r,id:"p"+i})),hist=items.map((r,i)=>({id:r.id,name:r.name,provider:r.provider,value:i===0?0:null}));
  for(const {spec} of chartExamples){
    const before=JSON.stringify(spec);
    for(const append of [true,false]){
      const h=pasteHistogramRows(spec,hist,append);
      if(spec.kind==="histogram"&&h.kind==="histogram"){assert.deepEqual(h.rows.slice(-2),hist);if(!append)assert.equal(h.rows,hist);}
      else assert.equal(h,spec);
      const input=spec.kind==="band-line"?items:hist.map((r,i)=>({id:r.id,name:r.name,provider:r.provider,values:i===0?[0,null,4]:[1,0,null]}));
      const next=pasteNativeTableRows(spec,input,append);
      if(next.kind==="band-line"){const rows=next.rows.slice(-2);
        assert.deepEqual(rows.map(q=>[q.id,q.x,q.low,q.value,q.high,q.breakBefore]),[["p0",2,0,null,1,false],["p1",0,-1,0,1,true]]);
        if(!append){const round=readChartSpec(JSON.stringify(next));if(round.kind!=="band-line")throw Error("band required");assert.deepEqual(round.rows,rows);}
      }else if(next.kind==="area-bubble"){assert.deepEqual(next.rows.slice(-2).map(q=>[q.id,q.x,q.y,q.area]),[["p0",0,null,4],["p1",1,0,null]]);}
      else if(next.kind==="bullet"){assert.deepEqual(next.rows.slice(-2).map(q=>[q.id,q.actual,q.target]),[["p0",0,null],["p1",1,0]]);}
      else assert.equal(next,spec);
      if(next!==spec&&"rows" in next&&"rows" in spec){assert.equal(next.rows.length,(append?spec.rows.length:0)+2);if(append)assert.equal(next.rows[0],spec.rows[0]);}
    }
    assert.equal(JSON.stringify(spec),before);
  }
});
