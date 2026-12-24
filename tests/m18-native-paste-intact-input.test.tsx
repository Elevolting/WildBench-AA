import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { HistogramPasteField } from "../src/app/builder/chart-library/histogram-paste-field";
import { NativeObservationPaste } from "../src/app/builder/chart-library/native-observation-paste";
import { parseHistogramPaste } from "../src/shared/charts/histogram-paste";
import { bandColumns, bulletColumns, bubbleColumns, parseBandObservationTable, parseObservationTable } from "../src/shared/charts/native-observation-table";

test("ordinary native paste controls pass the complete text to validation, not a browser-truncated prefix", () => {
  function unexpected():never { throw Error("rendering a paste preview must not apply a draft"); }
  const fixtures=[<HistogramPasteField key="histogram" count={2} apply={unexpected} onPending={unexpected}/>,
    ...[bulletColumns,bubbleColumns,bandColumns].map(columns=><NativeObservationPaste key={columns.length}
      columns={columns} count={2} bandRows={columns===bandColumns?[]:undefined} apply={unexpected} onPending={unexpected}/>)];
  for(const control of fixtures){
    const html=renderToStaticMarkup(control), attr=/<textarea\b([^>]*)>/.exec(html)?.[1];
    assert.notEqual(attr,undefined);assert.doesNotMatch(attr!,/\bmaxlength\s*=/i);
  }
});

test("each native parser admits a whole valid 120000-unit input but refuses 120001 without replacing any observations", () => {
  function boundary<T>(text:string,parse:(s:string)=>T){
    const value=parse(text),at=text.padEnd(120_000," ");
    assert.deepEqual(parse(at),value);
    assert.throws(()=>parse(at+" "),/超过 120000 字符/);
    return value;
  }
  assert.deepEqual(boundary("同名\t甲\t0\n同名\t甲\t",parseHistogramPaste).map(r=>r.value),[0,null]);
  assert.deepEqual(boundary("同名\t甲\t0\t",s=>parseObservationTable(s,bulletColumns))[0].values,[0,null]);
  assert.deepEqual(boundary("同名\t甲\t0\t\t2",s=>parseObservationTable(s,bubbleColumns))[0].values,[0,null,2]);
  assert.deepEqual(boundary("同名\t甲\t0\t\t0\t2",s=>parseBandObservationTable(s,false))[0].values,[0,null,0,2]);
});

test("reject the full 500-row input when its first 120000 units alone look valid but silently change an upper bound",()=>{
  const tsv=Array.from({length:500},(_,i)=>["名".repeat(i===0?71:118),"厂".repeat(60),
    String(1738368000000+i*86400000)+".0000000000","10000000.1234567","20000000.1234567","30000000.1234567"].join("\t")).join("\n");
  assert.equal(tsv.length,127952);assert.throws(()=>parseBandObservationTable(tsv,true),/超过 120000 字符/);
  const prefix=parseBandObservationTable(tsv.slice(0,120000),true);
  assert.equal(prefix.length,469);assert.equal(prefix[468].values[3],null);
  assert.equal(parseBandObservationTable(tsv.split("\n")[468],true)[0].values[3],30000000.1234567);
});
