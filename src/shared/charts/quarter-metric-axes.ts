import { nativeAxisCaption } from "../figure-frame";
import { formatExactValue,type XYChartSpec } from "./chart-spec";
import type { QuarterAggregatedRow } from "./quarter-aggregation";

export type QuarterAxes=Readonly<{key:string;x:string[];y:number[];yt:string[];caption:string;reversed:boolean}>;
type Rows=Readonly<{series:readonly string[];quarters:readonly QuarterAggregatedRow[]}>;
const compactText=(s:string,n:number)=>s.trim().length>0 && Array.from(s).length<=n && !/[\r\n\t\u0000-\u001f\u007f]/u.test(s);

/** Intentionally small: do not guess that a formatted date/price or an implicit
 * series is an ordinary metric. Failure only retains the old automatic axes.
 * Quarter medians and raw observations are never quantised or reordered. */
export function shortQuarterAxes(s:XYChartSpec,grouped:Rows):QuarterAxes|undefined {
  if(s.kind!=="quarter" || s.seriesRole!=="metric" || s.quarterAggregation!=="median" ||
    s.x.format!=="date" || s.x.scale!=="linear" || s.x.reversed ||
    (s.x.unit && !["utc","ms","毫秒"].includes(s.x.unit.trim().toLowerCase())) ||
    s.y.scale!=="linear" || s.y.format!=="number" || !s.y.unit || !compactText(s.y.label,24) ||
    !compactText(s.y.unit,12) || s.points.some(p=>!Number.isSafeInteger(p.x)) ||
    grouped.series.length!==1 || !compactText(grouped.series[0],30) ||
    grouped.quarters.length<2 || grouped.quarters.length>8)return;
  const x=grouped.quarters.map(q=>q.label),caption=nativeAxisCaption(s.y);
  // An existing suffix that disagrees with the registry needs an author
  // decision; never silently relabel a historical work on its numeric axis.
  if(!compactText(caption,30)||caption.includes(" · 登记单位：")||
    x.some(t=>!/^[0-9]{4} Q[1-4]$/u.test(t)) || new Set(x).size!==x.length)return;
  const values=grouped.quarters.flatMap(q=>q.values[0]===null?[]:[q.values[0]]);
  // Only choose a small decimal grid whose endpoints can be represented
  // without rounding an observation. Awkward/flat domains keep legacy ticks.
  const integers=values.map(v=>Math.round(v*1000));
  if(!values.length||values.some((v,i)=>!Number.isFinite(v)||Math.abs(v)>1000000||integers[i]/1000!==v))return;
  const lo=Math.min(...integers),hi=Math.max(...integers);if(!(lo<hi))return;
  let y:number[]=[];
  for(let power=1;!y.length && power<=1e10;power*=10){
    for(const m of [1,2,5]){
      const step=m*power,first=Math.floor(lo/step),last=Math.ceil(hi/step),count=last-first+1;
      if(count<2||count>5)continue;
      y=Array.from({length:count},(_,i)=>(first+i)*step/1000);break;
    }
  }
  const yt=y.map(v=>formatExactValue(v,"number"));
  if(!y.length || y[0]>lo/1000 || y[y.length-1]<hi/1000 || yt.some(t=>!compactText(t,12)) || new Set(yt).size!==yt.length)return;
  return {x,y,yt,caption,reversed:s.y.reversed,key:JSON.stringify([x,y,caption,s.y.reversed])};
}

export type InkSize={width:number;height:number};
export const quarterMargins={top:15,right:28,bottom:22,left:25} as const;
export const quarterYAxisWidth=60,quarterXAxisHeight=30;

/** CSS-pixel geometry of the same unstacked, single-line point scale used by
 * ComposedChart. Probe these actual glyphs in the live inherited typeface. */
export function quarterLabelsFit(plan:QuarterAxes,width:number,height:number,x:InkSize[],y:InkSize[],label:InkSize):boolean {
  if(!Number.isFinite(width+height) || width<600 || height<300 || x.length!==plan.x.length || y.length!==plan.y.length ||
    [...x,...y,label].some(d=>!Number.isFinite(d.width+d.height)||d.width<=0||d.height<=0))return false;
  const left=quarterMargins.left+quarterYAxisWidth,right=width-quarterMargins.right,
    top=quarterMargins.top,bottom=height-quarterMargins.bottom-quarterXAxisHeight;
  const stride=(right-left)/(x.length-1),ys=(bottom-top)/(y.length-1);
  return x.every((d,i)=>{
    const at=left+stride*i;
    return at-d.width/2>=2 && at+d.width/2<=width-2 && d.height<=quarterXAxisHeight-5 &&
      (!i || x[i-1].width/2+d.width/2+6<=stride);
  }) && y.every(d=>d.height+6<=ys && d.width+label.height+12<=quarterYAxisWidth) &&
    label.width+12<=bottom-top;
}
