import assert from "node:assert/strict";
import {test} from "node:test";
import {renderToStaticMarkup} from "react-dom/server";
import {HistogramThumbnail,HistogramView} from "../src/app/builder/chart-library/histogram-view";
import {readChartDocument,serializeChartDocument} from "../src/shared/charts/chart-document";
import {histogramCounts,histogramRectangles} from "../src/shared/charts/histogram";
import {histogramNativeScene,histogramNativeSvg} from "../src/shared/charts/histogram-native-svg";
import {nativeVectorPrintPages} from "../src/shared/charts/native-vector-pagination";

const figure=(values:readonly (number|null)[],reversed:boolean,edges:readonly number[]=[0,1,2])=>readChartDocument(JSON.stringify({
  kind:"histogram",title:"同一组边界",description:"替换观测",source:"合成",referenceUrl:"#",edges,
  measure:{label:"耗时",unit:"ms",format:"number",scale:"linear",better:"lower",reversed},
  rows:values.map((value,i)=>({id:"o"+i,name:"同名",provider:"合成",value}))
}));
const sentences=(str:string)=>str.replace(/<[^>]*>/gu,"").replace(/\s+/gu,"");
test("empty bins never claim a normalized peak of one; keep source values, counts, sign and the true-zero/tail-boundary chart",()=>{
  const cases=[
    {values:[null,null],counts:[0,0],heights:[0,0],outside:[0,0,2],reason:"缺测不当作零"},
    {values:[-1,3],counts:[0,0],heights:[0,0],outside:[1,1,0],reason:"有效原值均在边界外"},
    {values:[-1,3,null],counts:[0,0],heights:[0,0],outside:[1,1,1],reason:"有效原值均在边界外"},
    {values:[0,2,null],counts:[1,1],heights:[164,164],outside:[0,0,1],reason:"最高箱为1"},
    {values:[1,2,null],counts:[0,2],heights:[0,164],outside:[0,0,1],reason:"最高箱为1"}
  ] as const;
  for(const c of cases)for(const reversed of [false,true]){
    const doc=figure(c.values,reversed),s=doc.spec;if(s.kind!=="histogram")throw Error("histogram");
    const original=serializeChartDocument(doc),stats=histogramCounts(s.edges,s.rows.map(r=>r.value));
    assert.deepEqual(stats.bins.map(b=>b.count),c.counts);assert.deepEqual([stats.below,stats.above,stats.missing],c.outside);
    assert.deepEqual(stats.bins.map(b=>b.closedRight),[false,true]);assert.equal(stats.total,c.values.length);
    const occupied=c.counts.some(n=>n>0);
    assert.deepEqual(histogramRectangles(s.edges,reversed,stats.bins).map(r=>r.height),c.heights);
    const scene=histogramNativeScene(s);
    for(const out of [renderToStaticMarkup(<HistogramView spec={s}/>),histogramNativeSvg(scene,[]),
      nativeVectorPrintPages(scene).map(page=>histogramNativeSvg(page,[])).join("")]){
      const text=sentences(out);assert.ok(text.includes(c.reason));assert.equal(text.includes("最高箱为1"),occupied);
      assert.equal(text.includes("全部分箱频数为0，当前未绘柱"),!occupied);
      assert.ok(text.includes("小于首界"+c.outside[0]+"·大于末界"+c.outside[1]+"·缺测"+c.outside[2]));
    }
    assert.equal(serializeChartDocument(doc),original);assert.deepEqual(s.rows.map(r=>r.value),c.values);
  }
});

test("positive bins whose actual width or height is zero are explained without inventing a minimum; empty and nonzero subpixel bars are not counted",()=>{
  const m=Number.MIN_VALUE,scaled=[0,m,1e15] as const;
  const cases=[
    {edges:scaled,values:[0,1,1e15,null],counts:[1,2],lost:2},
    {edges:scaled,values:[0,null],counts:[1,0],lost:1},
    {edges:scaled,values:[1,1e15,null],counts:[0,2],lost:0},
    {edges:[0,m,1e-300,1e15],values:[0,m,1,1e15,null],counts:[1,1,2],lost:2},
    {edges:[0,1e-100,1e15],values:[0,1,1e15,null],counts:[1,2],lost:0},
    {edges:[0,1,5,12],values:[0,2,12,null],counts:[1,1,1],lost:0}
  ] as const;
  const packedSizes=(s:string)=>[...s.matchAll(/<rect x="[^"]+" y="[^"]+" width="([^"]+)" height="([^"]+)"/g)].map(v=>[+v[1],+v[2]]);
  for(const c of cases)for(const reversed of [false,true]){
    const doc=figure(c.values,reversed,c.edges),s=doc.spec;if(s.kind!=="histogram")throw Error("histogram");
    const before=serializeChartDocument(doc),stats=histogramCounts(s.edges,s.rows.map(r=>r.value));
    const sizes=histogramRectangles(s.edges,reversed,stats.bins).map(r=>[r.width,r.height]);
    assert.deepEqual(stats.bins.map(b=>b.count),c.counts);assert.equal(stats.missing,1);
    assert.equal(sizes.filter(([w,h],i)=>c.counts[i]>0&&(w===0||h===0)).length,c.lost);
    if(c.edges===scaled&&c.lost===2)assert.deepEqual(sizes,[[0,164],[624,0]]);
    if(c.edges[1]===1e-100)assert.ok(sizes[0][0]>0&&sizes[0][0]<1&&sizes[1][1]>0&&sizes[1][1]<1);
    const scene=histogramNativeScene(s),html=renderToStaticMarkup(<HistogramView spec={s}/>);
    for(const out of [html,histogramNativeSvg(scene,[]),nativeVectorPrintPages(scene).map(p=>histogramNativeSvg(p,[])).join("")]){
      const text=sentences(out);assert.deepEqual(packedSizes(out),sizes);
      assert.equal(text.includes("柱形不可见"),c.lost>0);
      if(c.lost)assert.ok(text.includes("当前尺度下有"+c.lost+"个非空箱的柱宽或柱高为0，柱形不可见；准确频数见明细。"));
      else assert.ok(text.includes("面积与频数成正比")&&text.includes("最高箱为1"));
      assert.ok(text.includes("箱内"+c.counts.reduce<number>((a,v)=>a+v,0)+"·小于首界0·大于末界0·缺测1"));
    }
    assert.deepEqual(packedSizes(renderToStaticMarkup(<HistogramThumbnail spec={s}/>)),sizes);
    assert.deepEqual(s.edges,c.edges);assert.deepEqual(s.rows.map(r=>r.value),c.values);assert.equal(serializeChartDocument(doc),before);
  }
});
