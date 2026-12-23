import assert from "node:assert/strict";
import {test} from "node:test";
import {renderToStaticMarkup} from "react-dom/server";
import {readChartSpec} from "../src/shared/charts/chart-spec";
import {BandLineView} from "../src/app/builder/chart-library/band-line-view";

test("UTC midnight uses its complete date; non-midnight retains all milliseconds and timezone, fractional-ms values stay exact",()=>{
 const x={label:"采集日期",unit:"UTC",format:"date",scale:"linear",better:"lower",reversed:true};
 const times=[Date.UTC(2026,0,1),Date.UTC(2026,0,1,12,34,56,789),.25];
 const spec=readChartSpec(JSON.stringify({kind:"band-line",title:"行读法",description:"合成",source:"合成",referenceUrl:"#",x,
  measure:{label:"值",unit:"分",format:"number",scale:"linear",better:"higher",reversed:false},
  rows:times.map((t,i)=>({id:"r"+i,name:"同名",provider:"合成",x:t,low:-1,value:0,high:i,breakBefore:i===1}))}));
 if(spec.kind!=="band-line")throw new Error("wrong kind");
 const rendered=renderToStaticMarkup(<BandLineView spec={spec}/>), body=rendered.split('<tbody role="rowgroup">')[1].split('</tbody>')[0];
 assert.deepEqual([...body.matchAll(/<time\b([^>]*)>([\s\S]*?)<\/time>/g)].map(m=>m[2].replace(/<[^>]*>/g,"")),["2026-01-01","2026-01-01T12:34:56.789Z"]);
 assert.match(body,/datetime="2026-01-01T00:00:00\.000Z"/i);assert.ok(body.includes("0.25 ms UTC"));
 assert.ok(rendered.includes("较早优先"));assert.ok(rendered.includes("越高越好"));
 assert.ok(rendered.includes("UTC 零点仅显示日期"));assert.equal((body.match(/role="rowheader"/g)||[]).length,3);
 assert.equal((body.match(/<td role="cell"/g)||[]).length,15);
 assert.deepEqual(spec.rows.map(r=>r.x),times);
});
