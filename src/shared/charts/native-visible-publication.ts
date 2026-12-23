import { unsafePublicationText } from "../publication-scope";
import { type JsonValue } from "../document-json";
import { readChartMeasures, type ChartMeasure } from "./chart-spec";
import type { ChartDocument } from "./chart-document";
import { histogramCounts, readHistogramEdges } from "./histogram";
import { readBulletBands, type BulletBand } from "./bullet";
import { checkBandObservation } from "./band-line";

export type NativePublicAxis=Pick<ChartMeasure,"label"|"unit"|"format"|"scale"|"better"|"reversed">;
type Identity={name:string;provider:string};
type Val=number|null;
type VisibleChart=
  | {kind:"histogram";measure:NativePublicAxis;edges:number[];counts:number[];below:number;above:number;missing:number;total:number}
  | {kind:"bullet";measure:NativePublicAxis;bands:BulletBand[];rows:(Identity&{actual:Val;target:Val})[]}
  | {kind:"area-bubble";x:NativePublicAxis;y:NativePublicAxis;measure:NativePublicAxis;rows:(Identity&{x:Val;y:Val;area:Val})[]}
  | {kind:"band-line";x:NativePublicAxis;measure:NativePublicAxis;rows:(Identity&{x:number;low:Val;value:Val;high:Val;breakBefore:boolean})[]};
export type NativeVisiblePublication={schema:4;kind:"chart";chart:VisibleChart};
function bad():never{throw new TypeError("原生数据快照字段或可见范围不符；未发布。");}
function obj(v:unknown,keys:readonly string[]):Record<string,unknown>{
  if(!v||typeof v!=="object"||Array.isArray(v)||
    (Object.getPrototypeOf(v)!==Object.prototype && Object.getPrototypeOf(v)!==null)||
    Object.keys(v).some(k=>!keys.includes(k)))return bad();
  return v as Record<string,unknown>;
}
function display(v:unknown,max:number):string{
  if(typeof v!=="string"||!v.trim()||v.trim()!==v||v.length>max||unsafePublicationText(v)||
    /[\w.+%-]+@[\w.-]+\.[a-z]{2,}/iu.test(v.normalize("NFKC"))) return bad();
  return v;
}
const units=(label:string,unit?:string)=>({label:display(label,60),...(unit!==undefined?{unit:display(unit,32)}:{})});
function copyAxis(a:ChartMeasure):NativePublicAxis {
  return {...units(a.label,a.unit),format:a.format,scale:a.scale,better:a.better,reversed:a.reversed};
}
function axis(v:unknown,allowDate=false):NativePublicAxis {
  const raw=obj(v,["label","unit","format","scale","better","reversed"]);
  // Check the text as supplied; the generic chart reader trims text.
  display(raw.label,60);if(Object.hasOwn(raw,"unit"))display(raw.unit,32);
  const a=readChartMeasures([raw as unknown as JsonValue],1)[0];
  if(a.scale!=="linear" || (!allowDate&&a.format==="date"))return bad();
  return copyAxis(a);
}
function qty(v:unknown):number{
  if(typeof v!=="number"||!Number.isFinite(v)||Math.abs(v)>1e15)return bad();
  return v;
}
const numeric=(v:unknown):Val=>v===null?null:qty(v);
function count(v:unknown):number {
  if(typeof v!=="number" || !Number.isSafeInteger(v)||v<0||v>500)return bad();return v;
}
function visibleRows<T>(v:unknown,read:(r:unknown)=>T):T[] {
  if(!Array.isArray(v)||v.length<1||v.length>500)return bad();
  return Array.from(v,read);
}
function row(v:unknown,fields:readonly string[]){
  const r=obj(v,["name","provider",...fields]);
  const identity={name:display(r.name,120),provider:display(r.provider,60)};
  return {r,identity};
}
/** Independent v4 format: no ranking/fake matrix, no private row identity,
 * authored title/description/source/URL, frame, style or personal library reference. */
export function readNativeVisiblePublication(raw:unknown):NativeVisiblePublication {
  const top=obj(raw,["schema","kind","chart"]);
  if(top.schema!==4||top.kind!=="chart"||!top.chart||typeof top.chart!=="object"||!("kind" in top.chart))return bad();
  const c=top.chart;
  const only=(...keys:string[])=>obj(c,["kind","measure",...keys]);
  const m=axis((c as {measure?:unknown}).measure);
  let chart:VisibleChart;
  if(c.kind==="histogram"){
    const h=only("edges","counts","below","above","missing","total"),edges=readHistogramEdges(h.edges);
    if(!Array.isArray(h.counts)||h.counts.length!==edges.length-1)return bad();
    const counts=Array.from(h.counts,count),below=count(h.below),above=count(h.above),missing=count(h.missing),total=count(h.total);
    if(total<1||counts.reduce((a,b)=>a+b,below+above+missing)!==total)return bad();
    chart={kind:c.kind,measure:m,edges,counts,below,above,missing,total};
  }else if(c.kind==="bullet"){
    const b=only("bands","rows");
    if(!Array.isArray(b.bands)||b.bands.length>8)return bad();
    for(const item of b.bands)display(obj(item,["low","high","label"]).label,60);
    const bands=readBulletBands(b.bands);
    const rows=visibleRows(b.rows,v=>{const {r,identity}=row(v,["actual","target"]);
      return {...identity,actual:numeric(r.actual),target:numeric(r.target)};});
    chart={kind:c.kind,measure:m,bands,rows};
  }else if(c.kind==="area-bubble"){
    const b=only("x","y","rows"),x=axis(b.x),y=axis(b.y);if(m.reversed)return bad();
    const rows=visibleRows(b.rows,v=>{const {r,identity}=row(v,["x","y","area"]),area=numeric(r.area);
      if(area!==null&&area<0)return bad();
      return {...identity,x:numeric(r.x),y:numeric(r.y),area};});
    chart={kind:c.kind,x,y,measure:m,rows};
  }else if(c.kind==="band-line"){
    const b=only("x","rows"),x=axis(b.x,true),seen=new Set<number>();
    const rows=visibleRows(b.rows,v=>{const {r,identity}=row(v,["x","low","value","high","breakBefore"]);
      const xv=qty(r.x);if(seen.has(xv)||typeof r.breakBefore!=="boolean")return bad();seen.add(xv);
      const values={x:xv,low:numeric(r.low),value:numeric(r.value),high:numeric(r.high)};checkBandObservation(values);
      return {...identity,...values,breakBefore:r.breakBefore};});
    chart={kind:c.kind,x,measure:m,rows};
  }else return bad();
  return {schema:4,kind:"chart",chart};
}
/** Project the confirmed ordinary source revision, never a scraped DOM
 * (<title> may contain a hidden title), a draft or a client-supplied snapshot. */
export function projectNativeVisiblePublication(doc:ChartDocument):NativeVisiblePublication {
  const s=doc.spec;let chart:VisibleChart;
  const names=(r:{name:string;provider:string})=>({name:r.name,provider:r.provider});
  switch(s.kind){
    case "histogram":{
      const {bins,below,above,missing,total}=histogramCounts(s.edges,s.rows.map(r=>r.value));
      chart={kind:s.kind,measure:copyAxis(s.measure),edges:s.edges,counts:bins.map(bin=>bin.count),below,above,missing,total};break;
    }
    case "bullet":
      chart={kind:s.kind,measure:copyAxis(s.measure),bands:s.bands.map(({low,high,label})=>({low,high,label})),
        rows:s.rows.map(r=>({...names(r),actual:r.actual,target:r.target}))};break;
    case "area-bubble":
      chart={kind:s.kind,x:copyAxis(s.x),y:copyAxis(s.y),measure:copyAxis(s.measure),
        rows:s.rows.map(r=>({...names(r),x:r.x,y:r.y,area:r.area}))};break;
    case "band-line":
      chart={kind:s.kind,x:copyAxis(s.x),measure:copyAxis(s.measure),
        rows:s.rows.map(r=>({...names(r),x:r.x,low:r.low,value:r.value,high:r.high,breakBefore:r.breakBefore===true}))};break;
    default:return bad();
  }
  return readNativeVisiblePublication({schema:4,kind:"chart",chart});
}
export const nativeVisibleBody=(snapshot:NativeVisiblePublication)=>JSON.stringify(readNativeVisiblePublication(snapshot));
