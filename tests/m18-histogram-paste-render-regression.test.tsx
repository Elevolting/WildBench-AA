import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHistogramPaste } from "../src/shared/charts/histogram-paste";
import { HistogramView } from "../src/app/builder/chart-library/histogram-view";
import { HistogramPasteField } from "../src/app/builder/chart-library/histogram-paste-field";
import { readChartSpec } from "../src/shared/charts/chart-spec";

test("TSV keeps same-name raw observations, Unicode zero, missing and signed decimal distinct",()=>{
 const text="\uFEFF名称\t厂商\t原值\r\n同名\t乙\t−２.５\r\n同名\t甲\t０\r\n同名\t甲\t\r\n";
 assert.deepEqual(parseHistogramPaste(text),[{name:"同名",provider:"乙",value:-2.5},{name:"同名",provider:"甲",value:0},{name:"同名",provider:"甲",value:null}]);
});
test("malformed or over-limit TSV rejects the whole replacement without dropping a row",()=>{
 const ok="同名\t甲\t0";
 for(const bad of ["","名称\t厂商\t原值","同名\t甲","同名\t甲\t0\textra","同名\t甲\t1e-400","同名\t甲\tNaN","同名\t甲\t1e16","同名\t甲\tno","\t甲\t0","同名\t\t0",ok+"\n\n",ok+"\n同名\t甲\t1e-400"]) assert.throws(()=>parseHistogramPaste(bad));
 assert.equal(parseHistogramPaste(Array(500).fill(ok).join("\n")).length,500);assert.throws(()=>parseHistogramPaste(Array(501).fill(ok).join("\n")));
});
test("opening paste controls alone does not apply anything and neither action is enabled without a preview",()=>{
 let applied=0;const html=renderToStaticMarkup(<HistogramPasteField count={2} onPending={()=>{}} apply={()=>{applied++;}}/>);
 assert.equal(applied,0); const buttons=[...html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/g)];
 assert.deepEqual(buttons.map(x=>[x[2],/\bdisabled\b/.test(x[1])]),[["追加到草稿",true],["替换全部草稿观测",true]]);
});
test("SVG histogram area equals frequency ratio in both directions and provides nonempty actual titles",()=>{
 for(const reversed of [false,true]){const spec=readChartSpec(JSON.stringify({kind:"histogram",title:"独立面积核",description:"测试",source:"合成",referenceUrl:"#",measure:{label:"延迟",unit:"ms",format:"number",better:"lower",scale:"linear",reversed},edges:[-2,0,1,9],rows:[-3,-2,-Number.MIN_VALUE,0,0,0.9999999999999999,1,8.99,9,10,null].map((value,i)=>({id:"r"+i,name:"同名",provider:"合成",value}))}));if(spec.kind!=="histogram")throw Error("wrong kind");
 const html=renderToStaticMarkup(<HistogramView spec={spec}/>),titles=[...html.matchAll(/<title>(.*?)<\/title>/g)].map(x=>x[1]);assert.deepEqual(titles,["独立面积核：频数密度","[-2, 0)：2 项","[0, 1)：3 项","[1, 9]：3 项"]);
 const rects=[...html.matchAll(/<rect\b([^>]+)>/g)].map(x=>Object.fromEntries([...x[1].matchAll(/\s(x|width|height)="([^"]+)"/g)].map(y=>[y[1],Number(y[2])])));assert.equal(rects.length,3);
 const areas=rects.map(r=>r.width*r.height);assert.ok(Math.abs(areas[0]/areas[1]-2/3)<1e-12);assert.ok(Math.abs(areas[1]/areas[2]-1)<1e-12);
 assert.ok(reversed?rects[0].x>rects[1].x&&rects[1].x>rects[2].x:rects[0].x<rects[1].x&&rects[1].x<rects[2].x);assert.ok(html.includes("全部 11 · 箱内 8 · 小于首界 1 · 大于末界 1 · 缺测 1"));}
});
