import { test } from "node:test";
import assert from "node:assert/strict";
import { blankChartFrom } from "../src/app/builder/chart-library/blank-chart-spec";
import type { ChartSpec } from "../src/app/builder/chart-library/chart-spec";

test("native blank creation borrows only the kind, with separate defaults and no source observations",()=>{
  const numeric={format:"number",scale:"linear",reversed:false,better:"higher"};
  const expected={
    "band-line":{x:{...numeric,label:"X 值"},measure:{...numeric,label:"观测值"}},
    "area-bubble":{x:{...numeric,label:"X 值"},y:{...numeric,label:"Y 值"},measure:{...numeric,label:"面积量"}},
    bullet:{measure:{label:"指标",...numeric},bands:[{low:0,high:1,label:"区段 1"}]},
    histogram:{measure:{label:"观测值",...numeric},edges:[0,1]}
  };
  for(const [k,fields] of Object.entries(expected)){
    const source=Object.freeze({kind:k,title:"不能继承的作者题名",rows:Object.freeze([{id:"source-observation"}])}) as unknown as ChartSpec;
    const want={title:"未命名图表",description:"作者新建图表",source:"作者提供（待补来源）",referenceUrl:"#",kind:k,...fields,rows:[]};
    const a=blankChartFrom(source)!, b=blankChartFrom(source)!;
    assert.equal(JSON.stringify(a),JSON.stringify(want));assert.deepEqual(b,a);
    if(!("measure" in a)||!("measure" in b)||!("rows" in a)||!("rows" in b))assert.fail();
    assert.notEqual(a.measure,b.measure);assert.notEqual(a.rows,b.rows);
    if(a.kind==="histogram"&&b.kind==="histogram")assert.notEqual(a.edges,b.edges);
    if(a.kind==="bullet"&&b.kind==="bullet")assert.notEqual(a.bands[0],b.bands[0]);
  }
});
