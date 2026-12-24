import assert from "node:assert/strict";
import { test } from "node:test";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { histogramNativeScene } from "../src/shared/charts/histogram-native-svg";
import { nativeObservationScene } from "../src/shared/charts/native-observation-svg";
import { nativeVectorPrintPages, type NativePrintableScene } from "../src/shared/charts/native-vector-pagination";

const m={label:"耗时",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:false};
const base={title:"分页合成",description:"作者注 & <保留>",source:"合成样例",referenceUrl:"#"};
function scene(kind:string,count:number,extreme=false):NativePrintableScene{
 const rows=Array.from({length:count},(_,i)=>{
  const common={id:"never-print-"+i,name:(extreme&&i===0?"行\n".repeat(55):"")+"条目"+String(i).padStart(3,"0"),provider:"合成"};
  return kind==="bullet"?{...common,actual:i%3?null:0,target:i}:
    kind==="area-bubble"?{...common,x:i,y:i%5?i:0,area:i%3?1:0}:
    kind==="band-line"?{...common,x:i,low:i-1,value:i,high:i+1,breakBefore:i%9===0}:{...common,value:i};
 });
 const raw={...base,kind,rows,...(kind==="bullet"?{measure:m,bands:[{low:0,high:3,label:"区间"}]}:
   kind==="area-bubble"?{x:m,y:m,measure:m}:kind==="band-line"?{x:m,measure:m}:
   {measure:m,edges:Array.from({length:65},(_,i)=>i)})};
 const spec=readChartSpec(JSON.stringify(raw));
 if(spec.kind==="histogram")return histogramNativeScene(spec);
 if(spec.kind==="bullet"||spec.kind==="area-bubble"||spec.kind==="band-line")return nativeObservationScene(spec);
 throw new TypeError("unexpected");
}
const counter=/<text x="\d+" y="\d+" text-anchor="end" font-size="15" fill="#[0-9a-f]+">\d+ \/ \d+<\/text>/g;
const texts=(s:string)=>[...s.matchAll(/<text\b[^>]*>(.*?)<\/text>/gs)].map(m=>m[1]);
test("four native scenes paginate whole data without rasterizing, duplicating or dropping labels, rows or private IDs",()=>{
 for(const k of ["histogram","bullet","area-bubble","band-line"]){
  const s=scene(k,77),pages=nativeVectorPrintPages(s);
  assert.ok(pages.length>1);
  assert.ok(pages.every(p=>p.width===1140&&p.height===1612));
  const visible=pages.map(p=>p.markup.replace(counter,""));
  assert.deepEqual(visible.flatMap(texts),texts(s.markup));
  const ink=s.printIndex.atoms.map(a=>a.markup).join("");
  assert.equal(ink,s.markup.replace(/^<rect\b[^>]*\/>/,""));
  const ids=pages.map(p=>new Set(texts(p.markup).flatMap(x=>x.match(/条目\d{3}/g)||[])));
  if(k!=="histogram")assert.equal(ids.reduce((sum,set)=>sum+set.size,0),77);
  for(const p of pages)assert.doesNotMatch(p.markup,/never-print-|<image\b|<foreignObject\b/);
  for(const line of ["polyline","polygon","circle","path","line"]){
   const re=new RegExp("<"+line+"\\b","g");
   assert.equal(visible.join("").match(re)?.length??0,s.markup.match(re)?.length??0);
  }
 }
});
test("short scene is exactly one original canvas; extremely tall row may split only at whole lines, preserving its text",()=>{
 const small=scene("bullet",2),[one]=nativeVectorPrintPages(small);
 assert.equal(one.height,small.height);assert.equal(one.markup,small.markup);
 const big=scene("bullet",80,true),pages=nativeVectorPrintPages(big);
 assert.deepEqual(pages.flatMap(p=>texts(p.markup.replace(counter,""))),texts(big.markup));
});
test("invalid index fails closed rather than returning a partial or duplicated page",()=>{
 const s=scene("bullet",80),idx=s.printIndex;
 assert.throws(()=>nativeVectorPrintPages({...s,printIndex:{...idx,atoms:idx.atoms.slice(1)}}));
 assert.throws(()=>nativeVectorPrintPages({...s,printIndex:{...idx,atoms:[{top:0,bottom:s.height,markup:"",preferredAfter:true}]}}));
});
