import {observationPosition} from "./linear-observation-position";
import {bandXDisplay} from "./band-x-display";
import {nativeDisplayFormat,nativeExactValue} from "./native-unit-display";
import type {ChartMeasure} from "./chart-spec";

type Dir="X"|"Y";
type Role="endpoint"|"zero"|"middle";
type Measure=Pick<ChartMeasure,"format"|"unit"|"reversed">;
export type NativeTickDomain=Readonly<{minX:number;maxX:number;minY:number;maxY:number}>;
type Tick={value:number;f:number;role:Role;lines:string[];full:string;note:boolean;lane:number;anchor:"start"|"middle"|"end";width:number};
export type CoordinatePaper={left:number;right:number;top:number;bottom:number;font:number;clear:number};
const day=86_400_000;
const ascii=(v:number)=>String(v===0?0:v).replace("e+","e");
function shortExact(v:number){
  const raw=ascii(v),sci=v.toExponential().replace("e+","e");
  return raw.length<=8||raw.length<=sci.length?raw:sci;
}
const minus=(s:string)=>s.replaceAll("-","−");
function scalar(value:number,axis:Measure,max:number){
  const kind=nativeDisplayFormat(axis);
  const affix=(s:string)=>kind==="usd"?"$"+s:kind==="percent"?s+"%":s;
  const exact=affix(minus(shortExact(value)));
  if(exact.length<=max)return {lines:[exact],note:false};
  const approx=Number(value.toPrecision(3));
  // A nonzero value is never labeled zero. A rounded tick explicitly says ≈.
  if(approx!==0&&approx!==value){
    const compact="≈"+affix(minus(shortExact(approx)));
    if(compact.length<=max)return {lines:[compact],note:true};
  }
  return {lines:[] as string[],note:true};
}
function wording(value:number,axis:Measure,dir:Dir) {
  const full=nativeExactValue(value,axis);
  if(axis.format==="date"){
    const d=bandXDisplay(value,"date");
    if(d.kind==="utc")return {full:d.text,lines:d.clock?[d.day,d.clock.slice(1).replace(/\.000Z$/,"Z")]:[d.day],note:false};
    const n=scalar(value,{...axis,format:"number"},11);
    return {full,lines:n.lines.length?[n.lines[0],"ms UTC"]:[],note:n.note};
  }
  return {full,...scalar(value,axis,dir==="X"?10:7)};
}
function axisTicks(lo:number,hi:number,m:Measure,dir:Dir,span:number,font:number) {
  const proposed:{v:number;role:Role}[]=[];
  function add(v:number,role:Role){if(Number.isFinite(v)&&v>=lo&&v<=hi&&!proposed.some(t=>t.v===v))proposed.push({v:v===0?0:v,role});}
  add(lo,"endpoint");add(hi,"endpoint");
  if(lo<hi){
    if(m.format!=="date"&&lo<0&&hi>0)add(0,"zero");
    const mid=lo+(hi-lo)/2;
    // A date midpoint is an actual UTC day boundary, not a synthetic observation.
    // No interior day in a short same-day span => endpoints only.
    const v=m.format==="date"?Math.ceil(mid/day-.5)*day:Number(mid.toPrecision(12));
    if(v>lo&&v<hi)add(v,"middle");
  }
  const items=proposed.map(({v,role})=>({value:v,role,f:observationPosition(v,lo,hi,m.reversed),...wording(v,m,dir)}));
  // Extremely close endpoints can round to the same apparent number. Give
  // those abbreviated values distinct keys plus their exact, adjacent key;
  // never distinguish observations by inventing another digit.
  function plain(lines:string[]){return lines.join(" ").replace(/^≈/,"");}
  const conflicts=items.map(t=>t.note&&items.some(u=>u!==t&&plain(t.lines)===plain(u.lines)));
  const tracks:[number,number][][]=[],out:Tick[]=[];
  for(const [i,t] of items.entries()){
    const lines=!t.lines.length||conflicts[i]?[dir+(i+1)]:t.lines;
    const width=Math.max(...lines.map(s=>s.length))*.79*font+font*.24;
    const anchor=dir==="X"&&t.f===0?"start":dir==="X"&&t.f===1?"end":"middle";
    const at=(dir==="X"?t.f:1-t.f)*span, extent=dir==="X"?width:font*1.2;
    const left=at-(anchor==="start"?0:anchor==="end"?extent:extent/2),right=left+extent;
    let lane=0;while(tracks[lane]?.some(([a,z])=>left<z+font*.45&&right>a-font*.45))lane++;
    // Always retain endpoints and the genuine zero in a crossing numeric domain.
    // If nearly coincident they may share a physical mark but get separate
    // label lanes. An optional midpoint never displaces a required one.
    if(t.role==="middle"&&lane)continue;
    (tracks[lane]??=[]).push([left,right]);
    out.push({...t,lines,width,anchor,lane});
  }
  return out;
}

/** Margins describe generated scale text, not the author's frame. No DOM,
 * hidden row IDs, tick observations, automatic data-domain growth or grid. */
export function nativeCoordinatePaper(d:NativeTickDomain,xAxis:Measure,yAxis:Measure,p:CoordinatePaper) {
  const {left,right,top,bottom,font,clear}=p,span=right-left,h=bottom-top;
  const xs=axisTicks(d.minX,d.maxX,xAxis,"X",span,font),ys=axisTicks(d.minY,d.maxY,yAxis,"Y",h,font);
  const yLaneWidth=ys.reduce((a,t)=>Math.max(a,t.width),0)+font*.6;
  const rowsInLane:number[]=[];
  for(const t of xs)rowsInLane[t.lane]=Math.max(rowsInLane[t.lane]??0,t.lines.length);
  const line=font*1.14;
  function laid(t:Tick,dir:Dir){
    const X=dir==="X",ax=X?left+span*t.f:left,ay=X?bottom:bottom-h*t.f;
    const offset=rowsInLane.slice(0,t.lane).reduce((a,b)=>a+b,0);
    const tx=X?ax:left-clear-t.lane*yLaneWidth;
    const ty=X?bottom+clear+font+offset*(line+3):ay+font*.34;
    return {...t,dir,ax,ay,tx,ty,x2:X?ax:left-5,y2:X?bottom+5:ay,
      anchor:X?t.anchor:"end" as const};
  }
  const ticks=[...xs.map(t=>laid(t,"X")),...ys.map(t=>laid(t,"Y"))];
  const minX=Math.min(...ticks.map(t=>t.tx-(t.anchor==="start"?0:t.anchor==="middle"?t.width/2:t.width)));
  const minY=Math.min(top,...ticks.map(t=>t.ty-font));
  const maxX=Math.max(right,...ticks.map(t=>t.tx+(t.anchor==="end"?0:t.anchor==="middle"?t.width/2:t.width)));
  const maxY=Math.max(bottom,...ticks.map(t=>t.ty+(t.lines.length-1)*line+font*.33));
  const notes=ticks.filter(t=>t.note).map(t=>t.dir+" 刻度 "+t.lines.join(" ")+"：完整值 "+t.full+"。");
  if(xAxis.format==="date")notes.unshift("X 日期刻度使用 UTC；中间日界是尺度，不代表新增观测。");
  return {ticks,notes,bounds:{minX,minY,maxX,maxY},font,line};
}
