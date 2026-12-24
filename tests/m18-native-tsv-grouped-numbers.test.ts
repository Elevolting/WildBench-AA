import assert from "node:assert/strict";
import {test} from "node:test";
import {formatExactValue} from "../src/shared/charts/chart-spec";
import {parseHistogramPaste} from "../src/shared/charts/histogram-paste";
import {bandColumns,bandUtcColumns,bulletColumns,bubbleColumns,parseBandObservationTable,parseObservationTable} from "../src/shared/charts/native-observation-table";

const row=(...values:string[])=>["同名,甲","合成，乙",...values].join("\t");
test("the native paper's unambiguous grouped number can return as the same scalar in all four editable tables",()=>{
  const decimal=formatExactValue(1234.5,"number"),integer=formatExactValue(1234567,"number");
  assert.equal(decimal,"1,234.5");assert.equal(integer,"1,234,567");
  assert.deepEqual(parseHistogramPaste(row(decimal)+"\n"+row("")),
    [{name:"同名,甲",provider:"合成，乙",value:1234.5},{name:"同名,甲",provider:"合成，乙",value:null}]);
  assert.deepEqual(parseObservationTable(row("−１，２３４．５０",integer),bulletColumns)[0].values,[-1234.5,1234567]);
  assert.deepEqual(parseObservationTable(row("-1,234,567","","０"),bubbleColumns)[0].values,[-1234567,null,0]);
  const header="名称\t厂商\tX 值\t下界\t中值\t上界\t此前断开\n";
  const [band]=parseBandObservationTable(header+row(decimal,"0","1,234.5","2,345.0","否"),false);
  assert.deepEqual(band.values,[1234.5,0,1234.5,2345]);assert.equal(band.breakBefore,false);
  assert.deepEqual(parseObservationTable(row("+1,000,000,000,000,000"),[{label:"原值"}])[0].values,[1e15]);
});
test("unknown comma conventions, invalid groups, symbols, underflow and over-limit values reject the whole paste",()=>{
  for(const text of ["1,234","1,23","1，２３４","1.234,50","12,34.5","0,123.45","1,23,456",
    "1,,234.5","1,234.","1,234.5e2","$1,234.50","1,234.5%","1,234.5 ms"]){
    assert.throws(()=>parseHistogramPaste(row("0")+"\n"+row(text)),/粘贴第 2 行.*1,234.*1234 或 1\.234/);
  }
  for(const text of ["1e-400","1,000,000,000,000,001","Infinity"])assert.throws(()=>parseHistogramPaste(row(text)));
  assert.throws(()=>parseObservationTable(row("0","0","-1,234.5"),bubbleColumns),/非负/);
  assert.throws(()=>parseObservationTable(row("1,234.5","","",""),bandUtcColumns),/UTC/);
  assert.deepEqual(parseObservationTable(row("1.234","1.25","2",""),bandColumns)[0].values,[1.234,1.25,2,null]);
});
